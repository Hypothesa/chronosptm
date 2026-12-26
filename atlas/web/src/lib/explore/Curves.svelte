<script lang="ts">
  // The Explorer's curves: the entity strip (name, kind, accession, the picker; the cards of the chosen entity, of
  // what your change moves, or of every node), a line of switches, and the cards (CurveCard.svelte). Folded, one bar.
  import { ENGINE_LABEL } from '../engine/engine'
  import { searchEntities, type CardCurves, type CurveView, type ModelEntity } from './cards'
  import CurveCard from './CurveCard.svelte'
  import type { Distance } from './distance'
  import { PANEL } from './panels'

  let { open, ontoggle, entities, entity, onentity, view, onview, cards, empty, t, t0, t1, timeUnit, ptm, onptm, phase, chips = null, drawn = '' }: {
    open: boolean
    ontoggle: () => void
    entities: ModelEntity[]
    entity: ModelEntity | null
    onentity: (key: string) => void
    view: CurveView
    onview: (v: CurveView) => void
    cards: CardCurves[]
    /** why there is no card */
    empty: string
    t: number
    t0: number
    t1: number
    timeUnit: string | null
    /** the derived (ptmcurve) chip is on */
    ptm: boolean
    onptm: (on: boolean) => void
    /** the model is opening, runs here (your change is simulated), or does not run here (stored curves only) */
    phase: 'opening' | 'runs' | 'unavailable'
    /** each card's distance chip (distance.ts), by the card's key */
    chips?: ((card: CardCurves) => { fitted: Distance | null; changed: Distance | null } | null) | null
    /** the scenario whose simulation the cards draw (its share-link text; empty: none) */
    drawn?: string
  } = $props()

  let picking = $state(false)
  let query = $state('')
  let active = $state(0)
  let search: HTMLInputElement | undefined = $state()
  let picker: HTMLElement | undefined = $state()
  const found = $derived(searchEntities(entities, query))
  const KIND_OF: Record<string, string> = { kinase: 'kinase activity', tf: 'TF activity', site: 'site', mrna: 'mRNA', protein: 'protein' }
  const summary = (e: ModelEntity) => {
    const sites = e.nodes.filter((n) => n.startsWith('site:')).length
    const rest = e.nodes.filter((n) => !n.startsWith('site:')).map((n) => KIND_OF[n.slice(0, n.indexOf(':'))])
    return [sites ? `${sites} site${sites === 1 ? '' : 's'}` : '', ...rest].filter(Boolean).join(', ')
  }
  function openPicker() {
    picking = !picking
    query = ''
    active = 0
    if (picking) queueMicrotask(() => search?.focus())
  }
  function choose(e: ModelEntity) {
    picking = false
    onentity(e.key)
  }
  function keys(e: KeyboardEvent) {
    if (e.key === 'ArrowDown') active = Math.min(active + 1, found.length - 1)
    else if (e.key === 'ArrowUp') active = Math.max(active - 1, 0)
    else if (e.key === 'Enter' && found[active]) choose(found[active])
    else if (e.key === 'Escape') picking = false
    else return
    e.preventDefault()
  }
  function outside(e: PointerEvent) {
    if (picking && picker && !picker.contains(e.target as Node)) picking = false
  }

  let areaH = $state(0)
  const rowH = $derived(Math.max(220, Math.floor((areaH - 12 - 10) / 2)))
</script>

<svelte:window onpointerdown={outside} />

<section class="curves" class:folded={!open} data-testid="curves" data-drawn={drawn} aria-label="Curves" id="explore-curves" style:--bar="{PANEL.bar}px">
  {#if !open}
    <div class="bar">
      <button type="button" class="fold ghost" aria-expanded="false" aria-controls="explore-curves" data-testid="plots-toggle" onclick={ontoggle}>▸ Curves</button>
      {#if entity}<span class="muted">{entity.name} · {cards.length} card{cards.length === 1 ? '' : 's'}</span>{/if}
    </div>
  {:else}
    <div class="strip" data-testid="entity-strip">
      <button type="button" class="fold ghost" aria-expanded="true" aria-controls="explore-curves" aria-label="Hide the curves" title="Hide the curves" data-testid="plots-toggle" onclick={ontoggle}>▾</button>
      {#if entity}
        <b class="name" data-testid="entity-name">{entity.name}</b>
        <span class="muted">{entity.kind}{entity.tf ? ' (and a TF)' : ''} · {entity.accession ? `accession ${entity.accession}` : 'no accession in the export'} · {summary(entity)}</span>
      {/if}
      <span class="pick" bind:this={picker}>
        <button type="button" class="tonal" aria-haspopup="listbox" aria-expanded={picking} data-testid="entity-picker" onclick={openPicker}>Entity ▾</button>
        {#if picking}
          <div class="popover">
            <input bind:this={search} bind:value={query} type="search" placeholder="Name, id or accession" aria-label="Find an entity of the model" aria-controls="entity-list" aria-activedescendant={found[active] ? `entity-opt-${active}` : undefined} data-testid="entity-search" onkeydown={keys} oninput={() => (active = 0)} />
            {#if found.length}
              <ul role="listbox" id="entity-list" aria-label="Entities of the model" data-scroll-panel>
                {#each found as e, i (e.key)}
                  <li role="option" id="entity-opt-{i}" tabindex="-1" aria-selected={e.key === entity?.key} class:active={i === active} onclick={() => choose(e)} onkeydown={(ev) => ev.key === 'Enter' && choose(e)}>
                    <b>{e.name}</b> <span class="muted">{e.kind} · {e.accession ?? e.id} · {summary(e)}</span>
                  </li>
                {/each}
              </ul>
            {:else}
              <p class="muted none" id="entity-list">No entity of the model matches.</p>
            {/if}
          </div>
        {/if}
      </span>
      <span class="seg views" role="group" aria-label="Cards">
        {#each [['chosen', 'Chosen'], ['changed', 'Changed'], ['all', 'All']] as const as [v, label] (v)}
          <button type="button" aria-pressed={view === v} onclick={() => onview(v)}>{label}</button>
        {/each}
      </span>
    </div>
    <div class="line">
      <span class:change={phase === 'runs'}>{phase === 'runs' ? `your change: ${ENGINE_LABEL}` : phase === 'opening' ? 'opening the model…' : 'the model does not run here: the stored trajectories only'}</span>
      <label class="chip-toggle"><input type="checkbox" checked={ptm} onchange={(e) => onptm(e.currentTarget.checked)} data-testid="derived-toggle" /> derived (ptmcurve)</label>
      <!-- F10: Similar: off | top k; F8: Show where the dynamics change -->
      <span class="later">
        <span class="seg" role="group" aria-label="Similar curves (not available yet)"><button type="button" disabled aria-pressed="true">Similar: off</button><button type="button" disabled aria-pressed="false">top k</button></span>
        <label class="muted"><input type="checkbox" disabled /> Show where the dynamics change</label>
      </span>
    </div>
    <div class="cards" data-scroll-panel bind:clientHeight={areaH} style:grid-auto-rows="minmax({rowH}px, auto)">
      {#each cards as card (card.key)}
        <CurveCard {card} {t} {t0} {t1} {timeUnit} height={rowH} chip={chips?.(card) ?? null} />
      {:else}
        <p class="empty" role="status">{empty}</p>
      {/each}
    </div>
  {/if}
</section>

<style>
  .curves { display: flex; flex-direction: column; min-height: 0; min-width: 0; flex: 1; }
  .curves.folded { flex: none; height: var(--bar); }
  .bar { display: flex; align-items: center; gap: 10px; height: var(--bar); box-sizing: border-box; padding: 0 12px; border-top: 1px solid var(--atlas-border); background: var(--atlas-surface); font-size: var(--pkv-text-sm); }
  .fold { padding: 2px 8px; font-weight: 700; color: var(--atlas-ink); }
  .strip { display: flex; align-items: center; gap: 10px; margin: 10px 12px 0; padding: 6px 10px; background: var(--atlas-surface); border: 1px solid var(--atlas-border); border-radius: 12px; min-width: 0; }
  .name { font-size: 1.05rem; }
  .strip > .muted { font-size: var(--pkv-text-sm); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
  .pick { position: relative; }
  .tonal { padding: 4px 10px; }
  .popover { position: absolute; top: calc(100% + 4px); left: 0; z-index: 20; width: 360px; background: var(--atlas-surface); border: 1px solid var(--atlas-border-strong); border-radius: 10px; box-shadow: var(--pkv-shadow-pop); padding: 6px; }
  .popover input { width: 100%; box-sizing: border-box; }
  .popover ul { list-style: none; margin: 6px 0 0; padding: 0; max-height: 280px; overflow-y: auto; }
  .popover li { padding: 5px 8px; border-radius: 6px; cursor: pointer; font-size: var(--pkv-text-sm); }
  .popover li.active, .popover li:hover { background: var(--atlas-accent-soft); }
  .popover .none { margin: 6px 8px; font-size: var(--pkv-text-sm); }
  .views { margin-left: auto; }
  .line { display: flex; align-items: center; gap: 12px; margin: 6px 12px 0; font-size: var(--pkv-text-xs); color: var(--atlas-ink-2); white-space: nowrap; min-width: 0; }
  .line > span:first-child { overflow: hidden; text-overflow: ellipsis; min-width: 0; }
  .line .change { color: var(--atlas-change); }
  .line .seg > button { padding: 1px 8px; font-size: var(--pkv-text-xs); }
  .chip-toggle { display: inline-flex; align-items: center; gap: 4px; border: 1px dashed var(--atlas-border-strong); border-radius: 999px; padding: 1px 8px; }
  .later { margin-left: auto; display: inline-flex; align-items: center; gap: 12px; }
  .cards { flex: 1; min-height: 0; overflow-y: auto; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; padding: 10px 12px 12px; align-content: start; }
  .cards .empty { grid-column: 1 / -1; }
</style>
