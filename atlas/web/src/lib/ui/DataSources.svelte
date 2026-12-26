<script lang="ts">
  // Data sources: one drawer per page (the Explorer's, Home's, a study's), from the snapshot's own records. What the
  // page shows comes from (the licence records of its studies, runs and networks, as atlas.json states them, with their
  // DOIs); where the snapshot comes from (atlas.json sources); how to cite it and the site's licences (what a page
  // footer carries, and the Explorer has none); and the files this visit read, each with its sha256 and how it was read.
  // A page's own records (Home's "left out, and why", a study's provenance) come after, as `children`.
  import type { Snippet } from 'svelte'
  import type { Atlas } from '../data/atlas'
  import type { Study } from '../data/types'
  import { readsOf } from '../data/reads'
  import { site } from '../state.svelte'
  import Drawer from './Drawer.svelte'

  let { atlas, open = $bindable(false), sub = null, studies = [], runs = [], networks = true, children }: {
    atlas: Atlas
    open?: boolean
    /** what the drawer is of, beside its title ("model run-1") */
    sub?: string | null
    /** the study keys and run ids whose records the page shows */
    studies?: string[]
    runs?: string[]
    /** the networks' records too (the page shows their edges' evidence) */
    networks?: boolean
    children?: Snippet
  } = $props()

  const a = $derived(atlas.json)
  const records = $derived([
    ...studies.map((key) => ({ scope: 'study', key })),
    ...runs.map((key) => ({ scope: 'run', key })),
    ...(networks ? a.licences.filter((l) => l.scope === 'network').map((l) => ({ scope: 'network', key: l.key })) : []),
  ].map(({ scope, key }) => ({ scope, key, record: atlas.licence(scope, key) ?? null })))
  /** the studies' citations as the export gives them (read when the drawer opens) */
  let cited = $state.raw<Study[] | null>(null)
  $effect(() => {
    if (!open || cited !== null || !studies.length) return
    atlas.studies().then((s) => (cited = s), () => (cited = []))
  })
  const citationOf = (key: string) => cited?.find((s) => s.study_key === key)?.citation ?? null
  const sources = $derived(
    Object.entries(a.sources).map(([name, s]) => {
      const t = (k: string) => (typeof s[k] === 'string' || typeof s[k] === 'number' ? String(s[k]) : null)
      // installed: the versions of the packages the gather ran with, by name
      const installed = name === 'installed' ? Object.entries(s).map(([k, v]) => `${k} ${String(v)}`).join(', ') : null
      return { name, version: t('version') ?? t('api_version'), tag: t('tag'), commit: t('commit'), sha256: t('sha256'), repository: t('repository'), what: t('what') ?? (installed ? `the packages the gather ran with: ${installed}` : null) }
    }),
  )
  const reads = $derived(readsOf(site.events))
  const cff = $derived(atlas.snap.has('CITATION.cff'))
</script>

<Drawer bind:open title="Data sources" {sub} close="Close data sources" testid="data-sources">
  <section aria-labelledby="ds-shows">
    <h3 id="ds-shows">What this page shows comes from</h3>
    <ul class="records">
      {#each records as r (`${r.scope} ${r.key}`)}
        <li data-testid="licence-record">
          <b>{r.scope} {r.key}</b>:
          {#if r.record}
            licence {r.record.license ?? 'not stated'}{r.record.attribution ? `; attribution: ${r.record.attribution}` : ''}{#if r.record.doi}; <a href="https://doi.org/{r.record.doi}" rel="noopener noreferrer" target="_blank">doi:{r.record.doi}</a>{/if}
          {:else}
            atlas.json holds no licence record of it
          {/if}
          {#if r.scope === 'study' && cited}<br /><span class="cite">citation: {citationOf(r.key) ?? 'no citation was given'}</span>{/if}
        </li>
      {/each}
    </ul>
  </section>

  <section aria-labelledby="ds-from">
    <h3 id="ds-from">Where the snapshot comes from</h3>
    <p class="how">Snapshot <code>{a.snapshot}</code>, format {a.format}{a.invented === true ? ', every input invented' : ''}: {a.files.length} files, {(a.bytes / 1e6).toFixed(2)} MB, each listed in atlas.json with its sha256.</p>
    <ul class="records">
      {#each sources as s (s.name)}
        <li data-testid="source">
          <b>{s.name}</b>{s.version ? ` ${s.version}` : ''}{s.tag ? ` (tag ${s.tag})` : ''}{#if s.commit} · commit <span class="sha">{s.commit}</span>{/if}{#if s.sha256} · sha256 <span class="sha">{s.sha256}</span>{/if}{#if s.repository} · <a href={s.repository} rel="noopener noreferrer" target="_blank">source</a>{/if}
          {#if s.what}<br /><span class="what">{s.what}</span>{/if}
        </li>
      {/each}
    </ul>
  </section>

  <section aria-labelledby="ds-cite">
    <h3 id="ds-cite">Cite and licences</h3>
    <p>
      {#if cff}Cite this snapshot with its <a href={atlas.snap.url('CITATION.cff')} download="CITATION.cff">CITATION.cff</a>, and every study whose data you use (above).{:else}The snapshot has no CITATION.cff: cite every study whose data you use (above).{/if}
      Each study, run and network keeps its own licence.
    </p>
    <p>The site is MIT-licensed (chronosptm atlas {__APP_VERSION__}). <a href="./THIRD_PARTY-LICENSES.txt">Third-party licences</a> holds every copyright notice and licence text of the code, fonts and modules it carries.</p>
  </section>

  {@render children?.()}

  <section aria-labelledby="ds-read">
    <h3 id="ds-read">Files this visit has read</h3>
    <p class="how">Each file is checked against the sha256 atlas.json lists once, when it is downloaded; a copy from this browser’s store is not hashed again.</p>
    {#if reads.length}
      <ul class="reads">
        {#each reads as r (r.path)}
          <li data-testid="read-row">
            <span class="path">{r.path}</span>
            <span class="sha">{atlas.snap.entry(r.path)?.sha256 ?? 'not listed in atlas.json'}</span>
            <span class="read" class:bad={r.kind === 'refused' || r.kind === 'failed'} data-testid="file-read">{r.words}</span>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="muted">None yet.</p>
    {/if}
  </section>
</Drawer>

<style>
  section { display: flex; flex-direction: column; gap: 6px; }
  section :global(p) { margin: 0; }
  h3 { margin: 0; font-size: 11px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--atlas-ink-3); }
  .how { color: var(--atlas-ink-2); font-size: var(--pkv-text-xs); line-height: 1.4; }
  .records, .reads { margin: 0; padding: 0; list-style: none; }
  .records li, .reads li { padding: 5px 0; border-top: 1px solid var(--atlas-border); overflow-wrap: anywhere; }
  .cite, .what { color: var(--atlas-ink-2); font-size: var(--pkv-text-xs); }
  .reads li { display: flex; flex-direction: column; gap: 1px; }
  .path { font-weight: 700; }
  .reads .sha { color: var(--atlas-ink-2); }
  .read { color: var(--atlas-ink-3); font-size: var(--pkv-text-xs); }
  .read.bad { color: var(--pkv-bad-ink); }
</style>
