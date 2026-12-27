<script lang="ts">
  // The atlas's one place for the words a view needs but need not show at all times: an ⓘ button that opens them beside
  // it, on hover, on keyboard focus and on a click (a click keeps them open until Escape, a click outside or a second
  // click). The words are in the page at all times (a screen reader and a search find them), only not shown. `mark`:
  // the words hold something about what is drawn now (a value not drawn, a note), so the button says so in its colour
  // and its name; never the only sign, since the words are there too.
  import type { Snippet } from 'svelte'

  let { label, mark = false, align = 'end', testid = 'info', glyph = 'ⓘ', children }: {
    /** the button's name ("About this card") */
    label: string
    mark?: boolean
    /** the side the words open towards from the button; auto: towards the end where they fit there, else the start
     *  (read as they open: a card in the first of a row of cards) */
    align?: 'start' | 'end' | 'auto'
    testid?: string
    /** the button's sign: ⓘ, or ? where it explains a quantity */
    glyph?: string
    children: Snippet
  } = $props()

  let pinned = $state(false)
  let hover = $state(false)
  let focus = $state(false)
  const open = $derived(pinned || hover || focus)
  const id = `info-${Math.random().toString(36).slice(2, 9)}`
  let root: HTMLElement | undefined = $state()
  let pop: HTMLElement | undefined = $state()
  /** auto: the side found as the words last opened */
  let fits = $state(true)
  $effect(() => {
    if (align !== 'auto' || !open || !root || !pop) return
    fits = root.getBoundingClientRect().right - pop.offsetWidth >= 8
  })
  const start = $derived(align === 'start' || (align === 'auto' && !fits))

  $effect(() => {
    if (!open) return
    const away = (e: PointerEvent) => {
      if (root && !root.contains(e.target as Node)) pinned = false
    }
    // Escape closes the words whichever way they opened, and does only that (Zen leaves on an Escape that reaches the
    // window); hover or focus opens them again once left and come back to
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      pinned = hover = focus = false
      e.stopPropagation()
      e.preventDefault()
    }
    document.addEventListener('pointerdown', away, true)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('pointerdown', away, true)
      document.removeEventListener('keydown', esc)
    }
  })
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<span class="info" bind:this={root} onpointerenter={() => (hover = true)} onpointerleave={() => (hover = false)}>
  <button type="button" class="ghost i" class:mark aria-label={mark ? `${label} (notes on what is drawn)` : label} aria-expanded={open} aria-controls={id} data-testid={testid}
    onclick={() => (pinned = !pinned)} onfocus={() => (focus = true)} onblur={() => (focus = false)}>{glyph}</button>
  <span class="pop" bind:this={pop} class:open class:start id={id} role="note" data-testid="{testid}-words">{@render children()}</span>
</span>

<style>
  .info { position: relative; display: inline-flex; align-items: center; }
  .i { padding: 0 4px; min-width: 0; line-height: 1.2; font-size: 0.95rem; color: var(--atlas-ink-3); background: transparent; border-radius: 6px; }
  .i.mark { color: var(--atlas-accent); }
  .pop { position: absolute; top: calc(100% + 4px); right: 0; z-index: 40; width: max-content; max-width: min(360px, 80vw); padding: 8px 10px; border-radius: 8px;
    background: var(--atlas-surface-2); color: var(--atlas-ink-2); border: 1px solid var(--atlas-border-strong); box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
    font-size: var(--pkv-text-xs); line-height: 1.4; font-weight: 400; text-align: left; white-space: normal; visibility: hidden; opacity: 0; transition: opacity 0.12s; }
  .pop.start { right: auto; left: 0; }
  .pop.open { visibility: visible; opacity: 1; }
  .pop :global(p) { margin: 0 0 4px; }
  .pop :global(p:last-child) { margin: 0; }
  .pop :global(ul) { margin: 0 0 4px; padding-left: 16px; }
</style>
