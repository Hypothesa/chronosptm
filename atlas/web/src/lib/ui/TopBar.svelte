<script lang="ts">
  // The top bar on every page but Zen: the atlas's name (a link to Home) with its mark (the five lanes' colours), where
  // the page is (its study, and the model on a model's page), the invented-data chip (its whole sentence for a reader
  // and in its tooltip) and, at the right, search. One theme (atlas.css), so no theme toggle. No sidebar of pages.
  // Zen keeps the one-line banner (Banners.svelte) instead, as it has no top bar.
  import { app } from '../../vendor/pkv/lib/ui/state.svelte'
  import { href, router } from '../route.svelte'
  import { site } from '../state.svelte'

  const r = $derived(router.route)
  /** the study a model's page belongs to (runs.json); null until read, or where the run is not in the snapshot */
  let runStudy = $state<{ id: string; study: string | null } | null>(null)
  $effect(() => {
    const atlas = site.atlas
    if (!atlas || r.page !== 'model' || !r.id) return
    const id = r.id
    if (runStudy?.id === id) return
    atlas.run(id).then((run) => { runStudy = { id, study: run?.study_key ?? null } }, () => { runStudy = { id, study: null } })
  })
  const study = $derived(r.page === 'study' ? r.id : r.page === 'model' && runStudy?.id === r.id ? runStudy.study : null)
  const snapshot = $derived(site.atlas?.json.snapshot ?? '')
  const inventedWords = $derived(`Invented data. Nothing in snapshot ${snapshot} is measured or real: every study, value, accession, citation and licence record in it is invented, to show the atlas working. None is a measurement, a study or a model run.`)
</script>

<header class="top">
  <a class="brand" href="#/"><span class="mark" aria-hidden="true"></span>chronosptm atlas</a>
  {#if r.page === 'study' || r.page === 'model'}
    <nav aria-label="Breadcrumb" class="crumbs" data-testid="crumbs">
      <a class="visually-hidden" href={href('home')}>Home</a>
      {#if study}<a href={href('study', study)}>{study}</a>{/if}
      {#if r.page === 'model'}{#if study}<span class="sep" aria-hidden="true">/</span>{/if}<span aria-current="page" class="here">{r.id}</span>{/if}
    </nav>
  {/if}
  {#if site.atlas?.json.invented}
    <!-- the chip says it in two words; its sentence is read out, and is its tooltip -->
    <span class="invented" role="note" data-testid="invented" title={inventedWords}><span class="visually-hidden">{inventedWords}</span><span aria-hidden="true" data-testid="invented-chip">invented data</span></span>
  {/if}
  <span class="grow"></span>
  <button class="ghost search" onclick={() => (app.paletteOpen = true)} aria-keyshortcuts="Control+K Meta+K" data-testid="open-palette">Search or jump… <kbd>Ctrl K</kbd></button>
</header>

<style>
  .top { grid-area: top; display: flex; align-items: center; gap: 14px; padding: 0 20px; border-bottom: 1px solid var(--atlas-border); background: var(--atlas-surface); height: 48px; box-sizing: border-box; min-width: 0; }
  .brand { font-weight: 700; color: var(--atlas-ink); text-decoration: none; display: flex; gap: 9px; align-items: center; letter-spacing: -0.01em; white-space: nowrap; font-size: 14.5px; }
  .mark { width: 16px; height: 16px; border-radius: 5px; display: inline-block; background: conic-gradient(from 210deg, var(--atlas-lane-kinase), var(--atlas-lane-site), var(--atlas-lane-tf), var(--atlas-lane-mrna), var(--atlas-lane-protein), var(--atlas-lane-kinase)); }
  .crumbs { display: flex; align-items: baseline; gap: 6px; min-width: 0; font-size: 13.5px; color: var(--atlas-ink-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .crumbs a { color: inherit; text-decoration: none; }
  .crumbs a:hover { color: var(--atlas-ink); text-decoration: underline; text-underline-offset: 2px; }
  .crumbs .sep { color: var(--atlas-ink-3); }
  .crumbs .here { color: var(--atlas-ink); font-weight: 700; }
  .invented { flex: none; font-size: 11.5px; font-weight: 600; color: var(--atlas-up); border: 1px solid color-mix(in srgb, var(--atlas-up) 55%, transparent); border-radius: 999px; padding: 1px 9px; line-height: 1.5; white-space: nowrap; cursor: help; }
  .grow { flex: 1; }
  .search { flex: none; display: inline-flex; align-items: center; gap: 14px; border: 1px solid var(--atlas-border-strong); border-radius: 8px; padding: 4px 10px; color: var(--atlas-ink-2); font-size: 13px; }
  kbd { font-family: inherit; font-size: 12px; color: var(--atlas-ink-3); border: 0; padding: 0; }
</style>
