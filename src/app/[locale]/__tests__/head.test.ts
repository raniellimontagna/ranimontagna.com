import { seasonOn, seasonWindowOn } from '@/shared/lib/seasons/seasons'
import { blockStorage } from '@/tests/mocks/storage'
import { buildThemeInitScript, THEME_INIT_SCRIPT } from '../theme-init-script'

const runThemeInitScript = () => {
  Function(THEME_INIT_SCRIPT)()
}

const root = document.documentElement
const visit = (path: string) => window.history.replaceState(null, '', path)
const today = (month: number, day: number, hour = 12, minute = 0) =>
  vi.setSystemTime(new Date(2026, month - 1, day, hour, minute))

describe('locale head theme init script', () => {
  beforeEach(() => {
    window.localStorage.clear()
    window.sessionStorage.clear()
    root.className = 'dark'
    root.style.colorScheme = ''
    root.removeAttribute('data-color-theme')
    root.removeAttribute('data-season')
    root.removeAttribute('data-retro')
    root.removeAttribute('data-retro-mode')
    visit('/')
  })

  it('applies the saved color theme before the client provider mounts', () => {
    window.localStorage.setItem(
      'theme-storage',
      JSON.stringify({ state: { theme: 'dark', colorTheme: 'rose' } }),
    )

    runThemeInitScript()

    expect(root).toHaveClass('dark')
    expect(root.style.colorScheme).toBe('dark')
    expect(root).toHaveAttribute('data-color-theme', 'rose')
  })
})

describe('locale head season', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    window.localStorage.clear()
    window.sessionStorage.clear()
    root.removeAttribute('data-season')
    root.removeAttribute('data-retro')
    root.removeAttribute('data-retro-mode')
    visit('/')
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('dresses the page for Christmas in December', () => {
    today(12, 10)
    runThemeInitScript()
    expect(root).toHaveAttribute('data-season', 'natal')
  })

  it('respects a visitor who turned Christmas off this year', () => {
    today(12, 10)
    window.localStorage.setItem('season-off:natal-2026', '1')
    runThemeInitScript()
    expect(root).not.toHaveAttribute('data-season')
  })

  it('hides the season for the tab with ?epoca=off', () => {
    today(12, 10)
    visit('/?epoca=off')
    runThemeInitScript()
    expect(root).not.toHaveAttribute('data-season')
    expect(window.sessionStorage.getItem('season-preview')).toBe('off')
  })

  it('previews Christmas before December and keeps it for the tab', () => {
    today(11, 15)
    visit('/?epoca=natal')
    runThemeInitScript()
    expect(root).toHaveAttribute('data-season', 'natal')

    root.removeAttribute('data-season')
    visit('/blog')
    runThemeInitScript()
    expect(root).toHaveAttribute('data-season', 'natal')
  })

  it('lets a preview win over a saved turn-off', () => {
    today(11, 15)
    window.localStorage.setItem('season-off:natal-2026', '1')
    visit('/?epoca=natal')
    runThemeInitScript()
    expect(root).toHaveAttribute('data-season', 'natal')
  })

  it('stays out of the way of a retro world', () => {
    today(12, 10)
    window.sessionStorage.setItem('retro-mode', 'xp')
    runThemeInitScript()
    expect(root).toHaveAttribute('data-retro', 'true')
    expect(root).not.toHaveAttribute('data-season')
  })

  it('still follows the date when storage is blocked', () => {
    today(12, 10)
    blockStorage()
    blockStorage(sessionStorage)
    expect(runThemeInitScript).not.toThrow()
    expect(root).toHaveAttribute('data-season', 'natal')
  })

  describe('Christmas portrait preload', () => {
    const preloads = () =>
      document.head.querySelectorAll('link[rel="preload"][imagesrcset*="/natal-v"]')

    beforeEach(() => {
      for (const link of preloads()) link.remove()
    })

    it.each(['/', '/en', '/es/'])(
      'starts the Christmas photo early on the home page %s',
      (path) => {
        today(12, 10)
        visit(path)
        runThemeInitScript()
        const [link] = preloads()
        expect(link).toHaveAttribute('as', 'image')
        expect(link).toHaveAttribute('fetchpriority', 'high')
        expect(link.getAttribute('imagesizes')).toBe('(max-width: 1023px) 100vw, 50vw')
      },
    )

    it('adds the preload once when the script runs twice (module and classic copies)', () => {
      today(12, 10)
      visit('/')
      runThemeInitScript()
      runThemeInitScript()
      expect(preloads()).toHaveLength(1)
    })

    it('skips other pages and other dates', () => {
      today(12, 10)
      visit('/blog')
      runThemeInitScript()
      expect(preloads()).toHaveLength(0)

      today(7, 15)
      visit('/')
      runThemeInitScript()
      expect(preloads()).toHaveLength(0)
    })
  })

  describe('plain portrait preload', () => {
    const preloads = () =>
      document.head.querySelectorAll('link[rel="preload"][imagesrcset*="/portrait/v"]')

    beforeEach(() => {
      for (const link of document.head.querySelectorAll('link[rel="preload"]')) link.remove()
    })

    it('starts the plain photo out of season on the home page, once', () => {
      today(7, 15)
      visit('/en')
      runThemeInitScript()
      runThemeInitScript()
      const [link, ...rest] = preloads()
      expect(rest).toHaveLength(0)
      expect(link).toHaveAttribute('fetchpriority', 'high')
      expect(link.getAttribute('imagesizes')).toBe('(max-width: 1023px) 100vw, 50vw')
    })

    it('starts the plain photo, not the seasonal one, in a retro world or with the season off', () => {
      today(12, 10)
      window.sessionStorage.setItem('retro-mode', 'xp')
      runThemeInitScript()
      expect(preloads()).toHaveLength(1)
      expect(document.head.querySelectorAll('link[imagesrcset*="/natal-v"]')).toHaveLength(0)
    })

    it('starts only the seasonal photo in season, and nothing off the home page', () => {
      today(12, 10)
      runThemeInitScript()
      expect(preloads()).toHaveLength(0)

      today(7, 15)
      visit('/blog')
      runThemeInitScript()
      expect(preloads()).toHaveLength(0)
    })
  })

  it.each([
    [11, 24, 23, 59],
    [11, 25, 0, 0],
    [12, 26, 23, 59],
    [12, 27, 0, 0],
    [7, 15, 12, 0],
  ])('agrees with seasonOn on %i/%i %i:%i', (month, day, hour, minute) => {
    today(month, day, hour, minute)
    runThemeInitScript()
    const expected = seasonOn(new Date(2026, month - 1, day, hour, minute))
    expect(root.getAttribute('data-season')).toBe(expected)
  })

  it('agrees with the calendar on every day from 2026 to 2040', () => {
    const misses: string[] = []
    for (
      let day = new Date(2026, 0, 1, 12);
      day.getFullYear() <= 2040;
      day.setDate(day.getDate() + 1)
    ) {
      vi.setSystemTime(day)
      root.removeAttribute('data-season')
      runThemeInitScript()
      const expected = seasonWindowOn(day)?.id ?? null
      if (root.getAttribute('data-season') !== expected) misses.push(day.toDateString())
    }
    expect(misses).toEqual([])
  })

  it('starts the white-shirt photo early on the home page at New Year', () => {
    for (const link of document.head.querySelectorAll('link[rel="preload"]')) link.remove()
    vi.setSystemTime(new Date(2026, 11, 28, 12))
    visit('/')
    runThemeInitScript()
    const links = document.head.querySelectorAll('link[rel="preload"][imagesrcset*="/reveillon-v"]')
    expect(links).toHaveLength(1)
  })

  it('places Easter-based windows like the calendar does, every day to 2040', () => {
    // Easter rules under the ids at hand, so the script's Easter maths runs too.
    const rules = [
      { id: 'natal', from: { easter: -57 }, to: { easter: -46 } },
      { id: 'reveillon', from: { easter: -7 }, to: { easter: 1 } },
    ] as const
    const script = buildThemeInitScript(rules)
    const misses: string[] = []
    for (
      let day = new Date(2026, 0, 1, 12);
      day.getFullYear() <= 2040;
      day.setDate(day.getDate() + 1)
    ) {
      vi.setSystemTime(day)
      root.removeAttribute('data-season')
      Function(script)()
      const expected = seasonWindowOn(day, rules)?.id ?? null
      if (root.getAttribute('data-season') !== expected) misses.push(day.toDateString())
    }
    expect(misses).toEqual([])
  })

  it('starts the carnival photo early on the home page in February', () => {
    for (const link of document.head.querySelectorAll('link[rel="preload"]')) link.remove()
    vi.setSystemTime(new Date(2027, 1, 1, 12))
    visit('/')
    runThemeInitScript()
    expect(root).toHaveAttribute('data-season', 'carnaval')
    expect(
      document.head.querySelectorAll('link[rel="preload"][imagesrcset*="/carnaval-v"]'),
    ).toHaveLength(1)
  })

  it('starts the bunny-ears photo early on the home page at Easter', () => {
    for (const link of document.head.querySelectorAll('link[rel="preload"]')) link.remove()
    vi.setSystemTime(new Date(2027, 2, 28, 12))
    visit('/')
    runThemeInitScript()
    expect(root).toHaveAttribute('data-season', 'pascoa')
    expect(
      document.head.querySelectorAll('link[rel="preload"][imagesrcset*="/pascoa-v"]'),
    ).toHaveLength(1)
  })

  it('starts the straw-hat photo early on the home page in June', () => {
    for (const link of document.head.querySelectorAll('link[rel="preload"]')) link.remove()
    vi.setSystemTime(new Date(2027, 5, 10, 12))
    visit('/')
    runThemeInitScript()
    expect(root).toHaveAttribute('data-season', 'junina')
    expect(
      document.head.querySelectorAll('link[rel="preload"][imagesrcset*="/junina-v"]'),
    ).toHaveLength(1)
  })

  it("starts the rubber-duck photo early on the home page on Programmer's Day", () => {
    for (const link of document.head.querySelectorAll('link[rel="preload"]')) link.remove()
    vi.setSystemTime(new Date(2028, 8, 12, 12))
    visit('/')
    runThemeInitScript()
    expect(root).toHaveAttribute('data-season', 'programador')
    expect(
      document.head.querySelectorAll('link[rel="preload"][imagesrcset*="/programador-v"]'),
    ).toHaveLength(1)
  })

  it('starts the vampire-cape photo early on the home page at Halloween', () => {
    for (const link of document.head.querySelectorAll('link[rel="preload"]')) link.remove()
    vi.setSystemTime(new Date(2027, 9, 30, 12))
    visit('/')
    runThemeInitScript()
    expect(root).toHaveAttribute('data-season', 'halloween')
    expect(
      document.head.querySelectorAll('link[rel="preload"][imagesrcset*="/halloween-v"]'),
    ).toHaveLength(1)
  })

  it('reads a New Year turn-off by the edition the season started in', () => {
    vi.setSystemTime(new Date(2027, 0, 2, 12))
    window.localStorage.setItem('season-off:reveillon-2026', '1')
    runThemeInitScript()
    expect(root).not.toHaveAttribute('data-season')

    window.localStorage.clear()
    window.localStorage.setItem('season-off:reveillon-2027', '1')
    runThemeInitScript()
    expect(root).toHaveAttribute('data-season', 'reveillon')
  })
})
