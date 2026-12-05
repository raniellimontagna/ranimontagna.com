'use client'

import { useEffect, useRef } from 'react'
import { preload } from 'react-dom'
import { prefersReducedMotion } from '@/shared/components/motion'
import { parseSeason, type SeasonId } from '@/shared/lib/seasons/seasons'
import { useRetroMode } from '@/shared/store/use-retro-mode/use-retro-mode'
import { useSeason } from '@/shared/store/use-season/use-season'
import {
  buildGlyphGrid,
  cellSizeFor,
  coverDestination,
  type GlyphCell,
  glyphFor,
  glyphSetFor,
} from './glyph-grid'
import type { PortraitImage } from './portrait-image'

type CodePortraitProps = {
  image: PortraitImage
  /** The same portrait dressed for a season, shown only while that season is on. */
  seasonImages?: Partial<Record<SeasonId, PortraitImage>>
  alt: string
  /** 0 shows only characters, 1 only the photo. */
  getReveal: () => number
}

const POINTER_RADIUS_SQ = 5200
const RANDOM_SWAP = 0.004
const BRIGHT_CELL = 0.78
const CROSSFADE_MS = 400
const MAX_DPR = 2
const OFF_CANVAS = -999

function readColors(canvas: HTMLCanvasElement) {
  const root = getComputedStyle(document.documentElement)
  const foreground =
    root.getPropertyValue('--foreground').trim() || getComputedStyle(canvas).color || 'white'
  const accent = root.getPropertyValue('--accent').trim() || foreground
  // Every season names the trio its glyphs light up in (seasons.css).
  const festive = ['--season-1', '--season-2', '--season-3'].map((name) =>
    root.getPropertyValue(name).trim(),
  )
  return { accent, foreground, festive: festive.every(Boolean) ? festive : null }
}

/**
 * The real photo, drawn as characters that turn into code near the pointer.
 * The <img> is the content: the canvas is decoration on top of it, and the
 * photo stays visible whenever the canvas cannot run.
 */
export function CodePortrait({ image, seasonImages, alt, getReveal }: CodePortraitProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const imgRef = useRef<HTMLImageElement>(null)
  const seasonRefs = useRef<Partial<Record<SeasonId, HTMLImageElement | null>>>({})
  const getRevealRef = useRef(getReveal)
  // Re-runs the effect when the visitor turns a season on or off.
  const season = useSeason((state) => state.active)
  const retro = useRetroMode((state) => state.active)
  const seasons = Object.entries(seasonImages ?? {}) as [SeasonId, PortraitImage][]

  useEffect(() => {
    getRevealRef.current = getReveal
  }, [getReveal])

  // biome-ignore lint/correctness/useExhaustiveDependencies: season and retro re-run the effect, which reads the live attributes.
  useEffect(() => {
    // The attributes, set before paint, are the truth: the stores catch up after hydration.
    // A retro world hides the seasonal photo (CSS), so the plain one is sampled then.
    const html = document.documentElement
    const active = html.dataset.retro ? null : parseSeason(html.dataset.season ?? null)
    const root = rootRef.current
    const canvas = canvasRef.current
    const img = (active && seasonRefs.current[active]) || imgRef.current
    if (!root || !canvas || !img || prefersReducedMotion()) return
    const glyphs = glyphSetFor(active)

    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let cells: GlyphCell[] = []
    let cell = cellSizeFor(window.innerWidth)
    let ready = false
    let builtSize = ''
    let visible = true
    let frame = 0
    let startedAt = 0
    let colors = readColors(canvas)
    let colorsStale = false
    const pointer = { x: OFF_CANVAS, y: OFF_CANVAS }
    const fontFamily = getComputedStyle(canvas).fontFamily || 'monospace'

    const build = () => {
      const rect = canvas.getBoundingClientRect()
      if (!rect.width || !rect.height || !img.naturalWidth) return

      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR)
      const nextCell = cellSizeFor(window.innerWidth)
      // Phones fire resize when the URL bar collapses, mid-reveal. Rebuilding then would
      // re-roll every cell's dissolve threshold, so only rebuild when the grid changes.
      const size = `${Math.round(rect.width)}x${Math.round(rect.height)}@${dpr}/${nextCell.w}/${img.naturalWidth}x${img.naturalHeight}`
      if (ready && size === builtSize) return
      builtSize = size

      canvas.width = rect.width * dpr
      canvas.height = rect.height * dpr
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

      cell = nextCell
      const cols = Math.ceil(rect.width / cell.w)
      const rows = Math.ceil(rect.height / cell.h)
      const sample = document.createElement('canvas')
      sample.width = cols
      sample.height = rows
      const sampleCtx = sample.getContext('2d')
      if (!sampleCtx) return

      const dest = coverDestination(img.naturalWidth, img.naturalHeight, cols, rows)
      sampleCtx.drawImage(img, dest.dx, dest.dy, dest.dw, dest.dh)
      cells = buildGlyphGrid(sampleCtx.getImageData(0, 0, cols, rows).data, cols, rows)

      if (!ready) startedAt = performance.now()
      ready = true
    }

    const draw = () => {
      if (colorsStale) {
        colors = readColors(canvas)
        colorsStale = false
      }

      const reveal = getRevealRef.current()
      const fadeIn = Math.min(1, (performance.now() - startedAt) / CROSSFADE_MS)
      img.style.opacity = String(Math.max(Math.min(1, reveal * 1.6), 1 - fadeIn))

      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.font = `600 ${cell.w * 1.25}px ${fontFamily}`
      ctx.textBaseline = 'top'

      for (const c of cells) {
        if (c.t < reveal * 1.15) continue

        const px = c.x * cell.w
        const py = c.y * cell.h
        const dx = px - pointer.x
        const dy = py - pointer.y
        const near = dx * dx + dy * dy < POINTER_RADIUS_SQ
        const swap = near || Math.random() < RANDOM_SWAP
        const ch = swap ? glyphs[Math.floor(Math.random() * glyphs.length)] : glyphFor(c.l)
        if (ch === ' ') continue

        ctx.globalAlpha = (0.35 + c.l * 0.65) * fadeIn
        ctx.fillStyle =
          near && active && colors.festive
            ? colors.festive[(c.x + c.y) % colors.festive.length]
            : near || c.l > BRIGHT_CELL
              ? colors.accent
              : colors.foreground
        ctx.fillText(ch, px, py)
      }
      ctx.globalAlpha = 1
    }

    const loop = () => {
      frame = 0
      if (!visible) return
      if (ready) draw()
      frame = requestAnimationFrame(loop)
    }

    const start = () => {
      if (!frame && visible) frame = requestAnimationFrame(loop)
    }

    const onLoad = () => {
      build()
      start()
    }
    const onResize = () => {
      if (ready) build()
    }
    const setPointer = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect()
      pointer.x = clientX - rect.left
      pointer.y = clientY - rect.top
    }
    const onPointerMove = (event: PointerEvent) => setPointer(event.clientX, event.clientY)
    const onTouchMove = (event: TouchEvent) => {
      const touch = event.touches[0]
      if (touch) setPointer(touch.clientX, touch.clientY)
    }
    const onPointerLeave = () => {
      pointer.x = OFF_CANVAS
      pointer.y = OFF_CANVAS
    }

    const visibility = new IntersectionObserver((entries) => {
      visible = entries[0]?.isIntersecting ?? true
      if (visible && ready) start()
    })
    visibility.observe(canvas)

    // Only a real theme change re-reads the colors: Lenis toggles classes on
    // <html> at every scroll start and stop.
    const themeOf = (classes: string | null) => /\b(light|dark)\b/.exec(classes ?? '')?.[1]
    const theme = new MutationObserver((records) => {
      for (const record of records) {
        if (
          record.attributeName === 'data-color-theme' ||
          record.attributeName === 'data-season' ||
          themeOf(record.oldValue) !== themeOf(document.documentElement.className)
        ) {
          colorsStale = true
        }
      }
    })
    theme.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-color-theme', 'data-season'],
      attributeOldValue: true,
    })

    img.addEventListener('load', onLoad)
    window.addEventListener('resize', onResize)
    root.addEventListener('pointermove', onPointerMove)
    root.addEventListener('pointerleave', onPointerLeave)
    root.addEventListener('touchmove', onTouchMove, { passive: true })

    // A photo that is already in is built in a task of its own: building measures the
    // page and reads the photo back, which would otherwise lengthen the hydration task.
    const buildLoaded =
      img.complete && img.naturalWidth > 0 ? window.setTimeout(onLoad, 0) : undefined

    return () => {
      window.clearTimeout(buildLoaded)
      cancelAnimationFrame(frame)
      visibility.disconnect()
      theme.disconnect()
      img.removeEventListener('load', onLoad)
      window.removeEventListener('resize', onResize)
      root.removeEventListener('pointermove', onPointerMove)
      root.removeEventListener('pointerleave', onPointerLeave)
      root.removeEventListener('touchmove', onTouchMove)
      img.style.opacity = ''
    }
  }, [season, retro])

  // With seasonal copies, the locale <head> init script preloads whichever photo the
  // date shows, and every copy is lazy: a hidden plain photo would otherwise download in
  // season and split the bandwidth with the one on screen (the LCP image).
  const seasonal = seasons.length > 0
  if (!seasonal) {
    preload(image.src, {
      as: 'image',
      imageSrcSet: image.srcSet,
      imageSizes: image.sizes,
      fetchPriority: 'high',
    })
  }

  return (
    <div
      ref={rootRef}
      data-testid="code-portrait"
      className="relative h-full w-full overflow-hidden"
    >
      {/* biome-ignore lint/performance/noImgElement: the canvas samples this exact element. */}
      <img
        ref={imgRef}
        src={image.src}
        srcSet={image.srcSet}
        sizes={image.sizes}
        alt={alt}
        fetchPriority="high"
        loading={seasonal ? 'lazy' : undefined}
        decoding="async"
        data-season-hide={seasons.map(([id]) => id).join(' ') || undefined}
        className="absolute inset-0 h-full w-full object-cover object-[50%_20%]"
      />
      {seasons.map(([id, seasonal]) => (
        // biome-ignore lint/performance/noImgElement: the canvas samples this exact element.
        <img
          key={id}
          ref={(element) => {
            seasonRefs.current[id] = element
          }}
          src={seasonal.src}
          srcSet={seasonal.srcSet}
          sizes={seasonal.sizes}
          alt={alt}
          loading="lazy"
          decoding="async"
          data-season-only={id}
          className="absolute inset-0 h-full w-full object-cover object-[50%_20%]"
        />
      ))}
      {/* biome-ignore lint/a11y/noAriaHiddenOnFocusable: decorative canvas with no tabindex; the img carries the content. */}
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full font-mono"
      />
    </div>
  )
}
