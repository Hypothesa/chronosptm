<script lang="ts">
  // The Explorer's model bar (Design A): the run's id, the model switcher (ModelSwitcher.svelte; who fitted the run is
  // its tooltip and the Model card's), one pill per change of your scenario (× undoes it; "+ Change" opens the knobs at
  // Experiments), then Zen mode (lib/zen/Zen.svelte), the Model card (ModelCard.svelte), Share (copies the link of this
  // view) and ⋯, a menu with the two external viewers (run/viewers.ts), Export (the cards' curves as CSV) and Data
  // sources. Where the page is (Home › its study › the run) is the top bar's (TopBar.svelte).
  import type { Atlas } from '../data/atlas'
  import type { RunEntry } from '../data/types'
  import { headerProvenance } from '../data/words'
  import { href } from '../route.svelte'
  import { viewerButtons } from '../run/viewers'
  import type { ChangeItem } from './knobrows'
  import type { Scenario } from './scenario'
  import ModelSwitcher from './ModelSwitcher.svelte'

  let { atlas, run, siblings, absolute, onshare, onexport, canExport, opensAt, linkOf, onchoose, oncard, cardOpen, onzen, onsources, changes = [], onundo, onaddchange, zenButton = $bindable() }: {
    atlas: Atlas
    run: RunEntry
    /** the runs of the run's study */
    siblings: RunEntry[]
    /** a snapshot path as its absolute URL */
    absolute: (path: string) => string
    onshare: () => void
    onexport: () => void
    canExport: boolean
    /** where another model opens, in words (null: it cannot be said) */
    opensAt: (r: RunEntry) => Promise<string | null>
    /** another model's link, the view kept */
    linkOf: (runId: string) => string
    onchoose: (runId: string) => void
    oncard: () => void
    /** the Model card is open */
    cardOpen: boolean
    /** to Zen mode */
    onzen: () => void
    /** the Data sources drawer */
    onsources: () => void
    /** the changes of your scenario, in words (knobrows.ts changeItems) */
    changes?: readonly ChangeItem[]
    /** a change undone: the scenario without it */
    onundo: (without: Scenario) => void
    /** "+ Change": the knobs, at Experiments */
    onaddchange: () => void
    /** the Zen mode button, which has the focus again when Zen is left */
    zenButton?: HTMLButtonElement
  } = $props()

  const buttons = $derived(viewerButtons(run, absolute))
  const why = 'Opens on the published site; sbml4humans and petab.de fetch the file from there'
  /** who fitted it, its fit in the words the switcher, the Model card and Study use (fitWords), when it was registered */
  const provenance = $derived(headerProvenance(run))
  const version = $derived((run.producer?.phoskintime_version ?? run.card?.producer?.phoskintime_version ?? null) as string | null)
  const uid = $props.id()

  // ---------------------------------------------------------------- ⋯: a menu button (arrows, Home/End, Escape)
  let more = $state(false)
  let moreBox: HTMLElement | undefined = $state()
  let moreButton: HTMLButtonElement | undefined = $state()
  let menu: HTMLElement | undefined = $state()
  const items = () => [...(menu?.querySelectorAll<HTMLElement>('[role=menuitem]:not(:disabled)') ?? [])]
  function openMenu(focusFirst: boolean) {
    more = true
    if (focusFirst) queueMicrotask(() => items()[0]?.focus())
  }
  function closeMenu(focus: boolean) {
    more = false
    if (focus) moreButton?.focus()
  }
  function menuKeys(e: KeyboardEvent) {
    const all = items()
    const at = all.indexOf(document.activeElement as HTMLElement)
    const go = (i: number) => { e.preventDefault(); all[(i + all.length) % all.length]?.focus() }
    if (e.key === 'ArrowDown') go(at + 1)
    else if (e.key === 'ArrowUp') go(at - 1)
    else if (e.key === 'Home') go(0)
    else if (e.key === 'End') go(all.length - 1)
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(true) }
    else if (e.key === 'Tab') closeMenu(false)
  }
  function buttonKeys(e: KeyboardEvent) {
    if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openMenu(true) }
  }
  /** a menu entry chosen: the menu closes, its action runs (a drawer gives the focus back to ⋯: Drawer.svelte) */
  function pick(action: () => void) {
    more = false
    action()
  }
  $effect(() => {
    if (!more) return
    const away = (e: PointerEvent) => { if (moreBox && !moreBox.contains(e.target as Node)) more = false }
    document.addEventListener('pointerdown', away, true)
    return () => document.removeEventListener('pointerdown', away, true)
  })
</script>

<header class="head" data-testid="model-bar">
  <h1>{run.run_id}</h1>
  <ModelSwitcher {atlas} {run} {siblings} {opensAt} {linkOf} {onchoose} tip={provenance.join(' · ')} describedby="{uid}-prov" />
  <!-- who fitted the run, for a reader (the switcher's tooltip shows it) -->
  <span class="visually-hidden" id="{uid}-prov" data-testid="header-provenance">{provenance.join(' · ')} · data: <a href={href('study', run.study_key)} tabindex="-1">{run.study_key}</a></span>
  <span class="div" aria-hidden="true"></span>
  <ul class="pills" aria-label="Your changes" data-testid="change-pills">
    {#each changes as c (c.key)}
      <li class="pill" data-testid="change-pill"><span>{c.text}</span><button type="button" class="x" aria-label="Undo: {c.text}" title="Undo this change" onclick={() => onundo(c.without)}>×</button></li>
    {/each}
    <li><button type="button" class="add" data-testid="add-change" title="Choose a change in the knobs (Experiments)" onclick={onaddchange}>+ Change</button></li>
  </ul>
  <span class="actions">
    <button type="button" class="tonal zen" title="The model's network alone, as livegraph draws it, with the knobs" data-testid="zen-mode" bind:this={zenButton} onclick={onzen}><svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><ellipse cx="8" cy="8" rx="7" ry="3.6" fill="none" stroke="currentColor" stroke-width="1.4" /><circle cx="8" cy="8" r="1.9" fill="currentColor" /></svg>Zen mode</button>
    <!-- beside Zen mode, not in ⋯ (zen.spec.ts keeps the two side by side) -->
    <button type="button" class="tonal" class:open={cardOpen} aria-haspopup="dialog" title={version ? `The run's files, fit and provenance (PhosKinTime ${version})` : "The run's files, fit and provenance"} data-testid="model-card" onclick={oncard}>Model card</button>
    <button type="button" class="primary" data-testid="share" title="Copy the link of this view: your changes are in it" onclick={onshare}>Share</button>
    <span class="more" bind:this={moreBox}>
      <button type="button" class="icon" aria-label="More" title="External viewers, export, data sources" aria-haspopup="menu" aria-expanded={more} aria-controls="{uid}-menu" id="{uid}-more" data-testid="header-more" bind:this={moreButton} onclick={() => (more ? closeMenu(false) : openMenu(false))} onkeydown={buttonKeys}>⋯</button>
      <div class="menu" class:open={more} role="menu" id="{uid}-menu" aria-labelledby="{uid}-more" data-testid="header-menu" tabindex="-1" bind:this={menu} onkeydown={menuKeys}>
        {#each buttons as b (b.id)}
          {@const name = b.id === 'sbml4humans' ? 'sbml4humans' : 'petab.de'}
          {#if b.url}
            <a role="menuitem" href={b.url} target="_blank" rel="noopener noreferrer" data-testid="open-{b.id}" onclick={() => (more = false)}><span>Open in {name}</span><small aria-hidden="true">↗</small></a>
          {:else}
            <button type="button" role="menuitem" class="off" disabled title="{b.label}: {why}" aria-describedby="explore-viewers-why" data-testid="open-{b.id}"><span>Open in {name}</span><small aria-hidden="true">↗</small></button>
          {/if}
        {/each}
        {#if buttons.some((b) => !b.url)}<span class="why" id="explore-viewers-why">{why}</span>{/if}
        {#if canExport}
          <button type="button" role="menuitem" data-testid="export" title="The curves of the cards shown, as a CSV file" onclick={() => pick(onexport)}><span>Export the curves</span><small>CSV</small></button>
        {:else}
          <button type="button" role="menuitem" class="off" disabled data-testid="export" title="No curves are shown to export"><span>Export the curves</span><small>CSV</small></button>
        {/if}
        <button type="button" role="menuitem" aria-haspopup="dialog" data-testid="header-data-sources" onclick={() => pick(onsources)}><span>Data sources</span></button>
      </div>
    </span>
  </span>
</header>

<style>
  .head { display: flex; align-items: center; gap: 12px; height: 52px; box-sizing: border-box; padding: 0 20px; border-bottom: 1px solid var(--atlas-border); background: var(--atlas-surface); min-width: 0; }
  h1 { margin: 0; font-size: 18px; letter-spacing: -0.01em; white-space: nowrap; }
  .div { width: 1px; height: 22px; background: var(--atlas-border-strong); flex: none; }
  .pills { display: flex; align-items: center; gap: 8px; margin: 0; padding: 0; list-style: none; min-width: 0; overflow: hidden; }
  .pill { display: inline-flex; align-items: center; gap: 6px; height: 30px; box-sizing: border-box; padding: 0 4px 0 12px; border-radius: 999px; background: var(--atlas-change-soft); border: 1px solid var(--atlas-change-border); color: var(--atlas-up); font-weight: 700; font-size: 13px; white-space: nowrap; }
  .pill .x { width: 22px; height: 22px; padding: 0; border-radius: 999px; background: #4d4234; color: var(--atlas-up); font-size: 14px; line-height: 1; font-weight: 400; }
  .pill .x:hover { box-shadow: inset 0 0 0 1px var(--atlas-up); }
  .add { height: 30px; padding: 0 12px; border-radius: 999px; background: transparent; border: 1px dashed var(--atlas-border-strong); color: var(--atlas-ink-2); font-weight: 400; font-size: 13px; white-space: nowrap; }
  .add:hover { border-color: var(--atlas-ink-3); box-shadow: none; color: var(--atlas-ink); }
  .actions { margin-left: auto; display: inline-flex; align-items: center; gap: 10px; flex: none; }
  .actions > button { height: 32px; padding: 0 14px; border-radius: 8px; }
  .zen { display: inline-flex; align-items: center; gap: 7px; }
  .more { position: relative; display: inline-flex; }
  .icon { width: 34px; height: 32px; padding: 0; border-radius: 8px; background: transparent; border: 1px solid var(--atlas-border-strong); color: var(--atlas-ink-2); font-size: 1rem; line-height: 1; }
  .icon[aria-expanded='true'] { background: var(--atlas-surface-2); }
  .tonal.open { box-shadow: inset 0 0 0 1px var(--atlas-accent); }
  .menu { position: absolute; top: calc(100% + 6px); right: 0; z-index: 40; display: none; flex-direction: column; align-items: stretch; padding: 6px; width: 270px; box-sizing: border-box; border-radius: 12px; background: var(--atlas-popover); border: 1px solid var(--atlas-popover-border); box-shadow: 0 14px 34px rgba(0, 0, 0, 0.5); }
  .menu.open { display: flex; }
  .menu [role='menuitem'] { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding: 8px 10px; border: 0; border-radius: 8px; background: transparent; color: var(--atlas-ink); font-size: 13.5px; font-weight: 400; text-align: left; text-decoration: none; cursor: pointer; }
  .menu [role='menuitem']:hover, .menu [role='menuitem']:focus-visible { background: var(--atlas-surface-2); box-shadow: none; }
  .menu [role='menuitem'].off, .menu [role='menuitem']:disabled { color: var(--atlas-ink-3); cursor: default; opacity: 1; }
  .menu small { color: var(--atlas-ink-3); font-size: 12px; white-space: nowrap; }
  .why { padding: 2px 10px 6px; font-size: var(--pkv-text-xs); color: var(--atlas-ink-3); }
  @media (max-width: 900px) { .pills { display: none; } .div { display: none; } }
</style>
