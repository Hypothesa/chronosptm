<script lang="ts">
  // The Study page (#/study/<key>, v3 screen 04): the study's citation, licence and design (export/studies.parquet, its
  // conditions and its measured values); its models (runs.json), each with its distance to measured (computed by the
  // atlas, runs/distances.json; null is "no distance", never 0) and "Explore the model" when the atlas can run it (the
  // snapshot holds its engine's files and parity reproduced: explore/runnable.ts), else "stored curves only" with the
  // reason, a link to the same Explorer; the entities it measured (measured values only;
  // lib/study.ts); its files, each with its sha256 and a download; and its Data sources drawer: the study's provenance,
  // the files the page's values come from, and the ChronosForge record the gather configuration linked to it.
  import Info from '../lib/ui/Info.svelte'
  import type { Atlas } from '../lib/data/atlas'
  import { P } from '../lib/data/atlas'
  import type { FileEntry, ForgeRelease, Measurement, Row, RunEntry, Study } from '../lib/data/types'
  import { href } from '../lib/route.svelte'
  import { modelIndex } from '../lib/search'
  import { entityModels, fmtSize, kindWords, linkedReleases, measuredEntities, replicateWords, studyFiles, unitsApart } from '../lib/study'
  import { DISTANCE_WORDS, distanceLine, fitWords } from '../lib/data/words'
  import type { Parity } from '../lib/engine/types'
  import { exploreChoice } from '../lib/explore/runnable'
  import DataSources from '../lib/ui/DataSources.svelte'

  let { atlas, key }: { atlas: Atlas; key: string } = $props()

  /** A file the page reads beside the study's own tables: what it holds, null where the snapshot has none, or why it
   *  could not be read (said in words where its values would be). */
  function optional<T>(path: string, read: () => Promise<T>): Promise<T | null | Error> {
    return atlas.snap.has(path) ? read().catch((e: unknown) => (e instanceof Error ? e : new Error(String(e)))) : Promise.resolve(null)
  }
  function ok<T>(v: T | null | Error): T | null {
    return v instanceof Error ? null : v
  }

  async function load() {
    const [study, conds, meas, ents, runs] = await Promise.all([atlas.study(key), atlas.conditions(), atlas.measurementsOfStudy(key), atlas.entities(), atlas.runs()])
    const models = runs.runs.filter((r) => r.study_key === key)
    const [distances, forge, derived, idx, parities] = await Promise.all([
      models.length ? optional(P.distances, () => atlas.distances()) : Promise.resolve(null),
      optional(P.forge, () => atlas.forge()),
      optional(P.derivedSources, () => atlas.derivedSources()),
      models.length ? modelIndex(atlas).catch(() => null) : Promise.resolve(null),
      // each model's engine/parity.json, where it has one: whether the Explorer runs it
      Promise.all(models.map((r) => (r.engine ? optional(`${r.engine}/parity.json`, () => atlas.snap.json<Parity>(`${r.engine}/parity.json`)) : Promise.resolve(null)))),
    ])
    const sources = ok(derived)?.sources.filter((s) => s.study_key === key) ?? []
    const releases = linkedReleases(ok(forge)?.releases ?? [], key)
    return {
      study,
      conditions: conds.filter((c) => c.study_key === key),
      /** the conditions the measured values name, where the conditions table has no row */
      named: [...new Set(meas.map((m) => m.condition).filter((c): c is string => typeof c === 'string' && c !== ''))].sort(),
      replicates: [...new Set(meas.map((m) => m.replicate ?? '(none)'))].sort(),
      times: [...new Set(meas.map((m) => m.time))].sort((a, b) => a - b),
      timeUnits: [...new Set(meas.map((m) => m.time_unit ?? 'not stated'))],
      entities: measuredEntities(meas, ents),
      /** each entity's measured values, a line per replicate (and condition), for its sparkline */
      traces: traces(meas),
      /** of the measured values: how many hold a value, how many are null (missing, never 0) */
      measured: meas.filter((m) => m.value !== null && m.value !== undefined).length,
      missing: meas.filter((m) => m.value === null || m.value === undefined).length,
      models,
      /** by model: the primary Explore, or its stored curves and why */
      choices: models.map((r, i) => exploreChoice(r, (p) => atlas.snap.has(p), parities[i])),
      distances,
      forge,
      releases,
      derived,
      sources,
      /** the model each entity opens; null where that could not be read (then no entity is said to have none) */
      best: models.length === 0 ? new Map<string, string>() : idx ? entityModels(idx, key) : null,
      files: studyFiles(atlas.json.files, { runs: models.map((r) => r.run_id), sources, forge: releases.length > 0 }),
    }
  }

  // ---------------------------------------------------------------- words for what the study's record states
  const PLURAL: Record<string, string> = { ptm_site: 'sites', transcript: 'mRNA', protein: 'proteins' }
  const layers = (s: Study) => (s.layers?.length ? s.layers.map((l) => PLURAL[l] ?? l.replaceAll('_', ' ')).join(', ') : 'not stated')
  const rowWords = (r: Row) => Object.entries(r).filter(([k, v]) => k !== 'study_key' && v !== null && v !== undefined).map(([k, v]) => `${k} ${String(v)}`).join(', ')
  function valueWords(s: Study): string {
    const type = `${s.value_type ?? 'value type not stated'}${s.value_type_declared === false ? ' (not declared by the source)' : ''}${s.input_value_type ? `, from ${s.input_value_type}` : ''}`
    return `${type} · units ${s.units ?? 'not stated'} · baseline time ${s.baseline_time ?? 'not stated'}`
  }
  const imputation = (s: Study) => (s.impute === true ? `the source imputed values; ${s.imputed_left_out ?? 'an unstated number of'} imputed values were left out of the export` : s.impute === false ? 'none' : 'not stated')

  // ---------------------------------------------------------------- the entities' sparklines: measured values only
  type Line = { t: number; v: number | null }[]
  const ekey = (id: string, kind: string) => `${id}\u0000${kind}`
  /** by entity id and kind: its measured values, a line per condition and replicate, in time order */
  function traces(meas: Measurement[]): Map<string, Line[]> {
    const by = new Map<string, Map<string, Line>>()
    for (const m of meas) {
      const k = ekey(m.entity_id, m.entity_kind)
      let lines = by.get(k)
      if (!lines) by.set(k, (lines = new Map()))
      const n = `${m.condition ?? ''}\u0000${m.replicate ?? ''}`
      let line = lines.get(n)
      if (!line) lines.set(n, (line = []))
      line.push({ t: m.time, v: typeof m.value === 'number' && Number.isFinite(m.value) ? m.value : null })
    }
    return new Map([...by].map(([k, lines]) => [k, [...lines.values()].map((l) => l.sort((a, b) => a.t - b.t))]))
  }
  /** a sparkline's paths (viewBox 300 × 24), its own value range, the study's time range; a null breaks the line */
  function spark(lines: Line[] | undefined, t0: number, t1: number): string[] {
    const vals = (lines ?? []).flatMap((l) => l.map((p) => p.v).filter((v): v is number => v !== null))
    if (!vals.length) return []
    let lo = Math.min(...vals)
    let hi = Math.max(...vals)
    if (hi === lo) [lo, hi] = [lo - 1, hi + 1]
    const x = (t: number) => (t1 === t0 ? 150 : ((t - t0) / (t1 - t0)) * 298 + 1)
    const y = (v: number) => 22 - ((v - lo) / (hi - lo)) * 20
    return (lines ?? [])
      .map((l) => {
        let d = ''
        let pen = false
        for (const p of l) {
          if (p.v === null) pen = false
          else {
            d += `${pen ? 'L' : 'M'}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`
            pen = true
          }
        }
        return d
      })
      .filter(Boolean)
  }
  const both = (xs: string[]) => new Intl.ListFormat('en', { type: 'conjunction' }).format(xs)
  /** the sparklines' column, in words: measured, the time range and its unit, the replicates (and conditions) */
  function sparkWords(times: number[], unit: string, replicates: string[], conditions: number): string {
    const reps = replicates.filter((r) => r !== '(none)')
    return ['Measured', times.length ? `${times[0]} → ${times[times.length - 1]} ${unit}` : null, reps.length ? both(reps) : null, conditions > 1 ? 'each condition' : null].filter(Boolean).join(', ')
  }
  /** the models of the study that fit an entity id, as runs.json lists their entities */
  const fitting = (models: RunEntry[], id: string) => models.filter((r) => r.entities?.includes(id)).length

  // ---------------------------------------------------------------- a model, as runs.json states it
  const whyNot = (c: ReturnType<typeof exploreChoice>) => ('why' in c ? c.why : '')
  const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)
  function described(r: RunEntry): string {
    const m = (r.card?.bundle?.model ?? {}) as Record<string, unknown>
    return [str(m.model_id) ? `Model ${m.model_id}${str(m.variant) ? `, ${m.variant}` : ''}` : 'The run card names no model', r.mechanism?.file ?? 'mechanism not stated'].join(' · ')
  }
  /** what fitted it and when, then how the fit ended: a row's two lines */
  function fitted(r: RunEntry): { by: string; fit: string } {
    const version = str(r.producer?.phoskintime_version) ?? str(r.card?.producer?.phoskintime_version)
    const registered = str(r.card?.registered_utc)?.slice(0, 10) ?? null
    return { by: [`PhosKinTime ${version ?? '(version not stated)'}`, registered ? `registered ${registered}` : null].filter(Boolean).join(' · '), fit: fitWords(r.card?.fit_status) }
  }

  // ---------------------------------------------------------------- a ChronosForge release, as its record states it
  /** a stored value in words: nothing stored is "not stated"; an object as `key value` pairs */
  const words = (v: unknown): string =>
    v === null || v === undefined
      ? 'not stated'
      : Array.isArray(v)
        ? v.map(words).join('; ')
        : typeof v === 'object'
          ? Object.entries(v as Record<string, unknown>).map(([k, x]) => `${k} ${typeof x === 'object' && x !== null ? `(${words(x)})` : words(x)}`).join(', ')
          : String(v)
  const label = (k: string) => k.replaceAll('_', ' ')
  /** what a release states besides its key, study, software, steps, files, record checksums and note, as stored */
  const OWN = ['key', 'study_key', 'study', 'software', 'steps', 'files', 'record_sha256', 'note']
  const rest = (f: ForgeRelease) => Object.entries(f).filter(([k]) => !OWN.includes(k))
  const entries = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.entries(v as Record<string, unknown>) : [])
  const list = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : [])
  const STEP_OWN = ['step', 'engine', 'profile', 'status', 'commands']

  // ---------------------------------------------------------------- the page
  let sources = $state(false)
  /** the entities shown before "Show all" */
  const FIRST = 10
  let allEntities = $state(false)
  /** the files the page's values come from, each listed in atlas.json with its sha256 */
  function valueFiles(models: number): { what: string; path: string }[] {
    return [
      { what: 'citation, licence, design and provenance', path: P.studies },
      { what: 'conditions', path: P.conditions },
      { what: 'time points, replicates and the entities measured', path: P.measurements },
      { what: 'the entities’ names', path: P.entities },
      { what: 'the models', path: P.runs },
      ...(models ? [{ what: 'distance to measured (computed by the atlas)', path: P.distances }] : []),
      { what: 'the ChronosForge record', path: P.forge },
      { what: 'the ptmcurve sources', path: P.derivedSources },
    ].filter((x) => atlas.snap.has(x.path))
  }
</script>

{#snippet file(f: FileEntry, base: string)}
  <li data-testid="file-row" data-path={f.path}>
    <div class="frow">
      <a href={atlas.snap.url(f.path)} download={f.path.split('/').pop()}>{f.path.slice(base.length)}</a>
      <span class="kind">{f.kind}</span>
      <span class="size">{fmtSize(f.bytes)}</span>
    </div>
    <details class="shaline"><summary class="label">sha256</summary> <span class="fsha">{f.sha256}</span></details>
  </li>
{/snippet}

{#snippet release(f: ForgeRelease, licence: string | null, i: number)}
  <article class="rel" data-testid="forge-release" aria-labelledby="forge-{i}">
    <h4 id="forge-{i}">release {f.key}</h4>
    <p class="how" data-testid="forge-licence">Its licence is the study’s: {licence ?? 'not stated'}. ChronosForge’s study record has no licence; the gather configuration links this release to {key}.</p>
    <dl class="kv">
      {#each rest(f) as [k, v] (k)}<dt>{label(k)}</dt><dd>{words(v)}</dd>{/each}
      {#if f.study}<dt>study record</dt><dd>{words(f.study)}</dd>{/if}
      {#if entries(f.software).length}
        <dt>software</dt>
        <dd><ul class="plain">{#each entries(f.software) as [k, v] (k)}<li>{k} {typeof v === 'object' && v !== null ? `(${words(v)})` : words(v)}</li>{/each}</ul></dd>
      {/if}
      {#if entries(f.record_sha256).length}
        <dt>record sha256</dt>
        <dd><ul class="plain">{#each entries(f.record_sha256) as [k, v] (k)}<li>{k} <span class="sha">{words(v)}</span></li>{/each}</ul></dd>
      {/if}
    </dl>
    {#if list(f.steps).length}
      <h5>Steps</h5>
      <ul class="steps">
        {#each list(f.steps) as st, j (j)}
          <li>
            <b>{words(st.step)}</b> · {words(st.engine)}{st.profile !== undefined ? ` · profile ${words(st.profile)}` : ''} · {words(st.status)}
            {#each list(st.commands) as c, n (n)}<code class="cmd">{String(c)}</code>{/each}
            {#each Object.entries(st).filter(([k]) => !STEP_OWN.includes(k)) as [k, v] (k)}<span class="more">{label(k)}: {words(v)}</span>{/each}
          </li>
        {/each}
      </ul>
    {/if}
    {#if list(f.files).length}
      <h5>Files of the release <span class="muted">(as its record lists them; not in this snapshot)</span></h5>
      <ul class="steps">
        {#each list(f.files) as x, j (j)}
          <li><b>{words(x.path)}</b> · {words(x.category)} · {typeof x.size_bytes === 'number' ? fmtSize(x.size_bytes) : 'size not stated'}<span class="more">sha256 <span class="sha">{words(x.sha256)}</span></span></li>
        {/each}
      </ul>
    {/if}
    {#if f.note}<p class="how">note: {String(f.note)}</p>{/if}
  </article>
{/snippet}

{#await load()}
  <p class="muted" role="status">Reading {key}…</p>
{:then d}
  <div class="study">
    {#if !d.study}
      <header class="page-head"><h1>{key}</h1></header>
      <p class="empty">No study {key} in this snapshot’s public export.</p>
    {:else}
      {@const s = d.study}
      {@const apart = unitsApart(s?.time_unit ?? null, d.timeUnits)}
      {@const unit = s.time_unit ?? d.timeUnits.join(', ')}
      {@const t0 = d.times[0] ?? 0}
      {@const t1 = d.times[d.times.length - 1] ?? 0}
      {@const allFiles = [...d.files.shared, ...d.files.models.flatMap((g) => g.files)]}
      <div class="cols">
        <div class="main">
          <header class="head">
            <div class="title">
              <div class="trow">
                <h1>{s.study_key}</h1>
                <span class="chip lic" data-testid="study-licence" title="the study’s licence">{s.license ?? 'licence not stated'}</span>
                <button type="button" aria-haspopup="dialog" onclick={() => (sources = true)} data-testid="data-sources-open">Data sources</button>
              </div>
              <p class="sub">
                {[s.name, s.value_type ? `${s.value_type}${s.input_value_type ? ` from ${s.input_value_type}` : ''}` : null, `${d.entities.length} ${d.entities.length === 1 ? 'entity' : 'entities'}`, `${d.measured} measured ${d.measured === 1 ? 'value' : 'values'}`, d.missing ? `${d.missing} missing (null)` : null].filter(Boolean).join(' · ')}
              </p>
            </div>
          </header>

          <section class="block" aria-labelledby="h-models" data-testid="models">
            <div class="hrow"><h2 id="h-models">Models fitted to this study <span class="count">· {d.models.length}</span></h2>
            {#if d.models.length}
              <Info label="How the models' distance is computed, and what Explore the model opens" align="start" testid="models-info"><span class="how" data-testid="models-how">
                {DISTANCE_WORDS}, from the run’s stored trajectories (runs/distances.json{d.distances instanceof Error ? `, which could not be read: ${d.distances.message}` : ''}); the points compared in brackets; the smaller, the closer.
                “Explore the model” runs it in your browser where the snapshot holds its engine’s files and the atlas’s compiled model reproduced the run’s stored trajectories (engine/parity.json); otherwise its stored curves open in the Explorer.
              </span></Info>
            {/if}</div>
            {#if d.models.length}
              <div class="mrows">
                {#each d.models as r, i (r.run_id)}
                  {@const f = fitted(r)}
                  <article class="mrow" data-testid="model" aria-labelledby="model-{i}">
                    <h3 id="model-{i}">{r.run_id}</h3>
                    <div class="meta">
                      <p class="line">{described(r)} · {f.by}</p>
                      <p class="line">{f.fit} · <span data-testid="model-distance">{distanceLine(d.distances, r.run_id)}</span>{#if r.entities} · <span class="soft">fits {r.entities.length} measured entity {r.entities.length === 1 ? 'id' : 'ids'}</span>{/if}</p>
                    </div>
                    <div class="act">
                      {#if d.choices[i].runs}
                        <a class="button primary" href={href('model', r.run_id)} aria-describedby="model-{i}" data-testid="explore">Explore the model</a>
                      {:else}
                        <p class="stored" data-testid="stored-only"><b>stored curves only</b>: {whyNot(d.choices[i])}. <a href={href('model', r.run_id)} aria-describedby="model-{i}">Its stored curves</a></p>
                      {/if}
                    </div>
                  </article>
                {/each}
              </div>
            {:else}
              <p class="empty">No public model is fitted to this study.</p>
            {/if}
          </section>

          <section class="block" aria-labelledby="h-ent" data-testid="entities">
            <div class="hrow"><h2 id="h-ent">Entities measured <span class="count">· {d.entities.length}</span></h2>
              <Info label="What is counted" align="start" testid="entities-info"><span class="how">measured values only (export/measurements.parquet): no derived (ptmcurve) or model curve is counted. An entity opens the Explorer of this study’s best model that fits it.</span></Info></div>
            {#if d.entities.length}
              {@const sw = sparkWords(d.times, unit, d.replicates, Math.max(d.conditions.length, d.named.length))}
              <table class="tbl">
                <colgroup><col class="c-ent" /><col class="c-kind" /><col /><col class="c-n" /><col class="c-miss" /></colgroup>
                <thead><tr><th scope="col">Entity</th><th scope="col">Kind</th><th scope="col" data-testid="spark-head">{sw}</th><th scope="col" class="n">Values</th><th scope="col" class="n">Missing (null)</th></tr></thead>
                <tbody>
                  {#each allEntities ? d.entities : d.entities.slice(0, FIRST) as e (`${e.entity_id} ${e.entity_kind}`)}
                    {@const m = d.best?.get(e.entity_id)}
                    {@const n = fitting(d.models, e.entity_id)}
                    {@const paths = spark(d.traces.get(ekey(e.entity_id, e.entity_kind)), t0, t1)}
                    <tr data-testid="entity-row" data-entity={e.entity_id} data-kind={e.entity_kind}>
                      <td>
                        {#if m}<a href={href('model', m, { entity: e.entity_id })}>{e.label}</a>{#if n}<span class="fit" title="{n} {n === 1 ? 'model' : 'models'} of this study fit it">&nbsp;{n} {n === 1 ? 'model' : 'models'}</span>{/if}{:else}<span class="ename">{e.label}</span>{#if d.best}<span class="none">&nbsp;no model of this study fits it</span>{/if}{/if}
                        {#if e.label !== e.entity_id}<small class="id">{e.entity_id}</small>{/if}
                      </td>
                      <td class="soft">{kindWords(e.entity_kind)}</td>
                      <td class="sp">
                        {#if paths.length}
                          <svg viewBox="0 0 300 24" preserveAspectRatio="none" role="img" aria-label="{e.label}: {sw}">{#each paths as p, j (j)}<path d={p} />{/each}</svg>
                        {:else}<span class="muted">no measured value</span>{/if}
                      </td>
                      <td class="n">{e.values}</td>
                      <td class="n" class:zero={e.missing === 0}>{e.missing}</td>
                    </tr>
                  {/each}
                </tbody>
              </table>
              {#if d.entities.length > FIRST && !allEntities}<button type="button" class="link" data-testid="show-all" onclick={() => (allEntities = true)}>Show all {d.entities.length} entities</button>{/if}
            {:else}
              <p class="empty">The export holds no measured value of this study.</p>
            {/if}
          </section>
        </div>

        <aside class="side" aria-label="About this study">
          <section class="panel" aria-labelledby="h-design">
            <h2 id="h-design">Design</h2>
            <dl class="kv">
              <dt>conditions</dt>
              <dd>{#if d.conditions.length}{d.conditions.map(rowWords).join(' · ')}{:else if d.named.length}{d.named.join(' · ')} (as the measured values name them){:else}one implicit condition (the conditions table has no row for this study){/if}</dd>
              <dt>time points</dt>
              <dd>{#if d.times.length}{d.times.join(', ')} {s.time_unit ?? '(time unit not stated)'}{s.time_unit_declared === false ? ' (time unit not declared by the source)' : ''}{apart === null ? '' : ` (the measured values: ${apart})`}{:else}none: the export holds no measured value of this study{/if}</dd>
              <dt>layers</dt><dd>{layers(s)}</dd>
              <dt>replicates</dt><dd>{replicateWords(d.replicates)}{s.replicates_kept === true ? ' · kept apart, not averaged' : ''}</dd>
              <dt>values</dt><dd>{valueWords(s)}</dd>
              <dt>imputation</dt><dd>{imputation(s)}</dd>
              <dt>disease (DOID)</dt><dd>{s.disease_doid ?? 'not stated'}</dd>
              <dt>condition</dt><dd>{s.condition ?? 'not stated'}</dd>
              <dt>readout</dt><dd>{s.readout ?? 'not stated'}</dd>
            </dl>
          </section>

          <section class="panel" aria-labelledby="h-cite">
            <h2 id="h-cite">Citation and licence</h2>
            <dl class="kv">
              <dt>citation</dt>
              <dd data-testid="study-citation">{#if s.citation}{s.citation}{:else}<span class="muted">no citation was given</span> (the DOI and the source below are what the snapshot holds){/if}</dd>
              <dt>DOI</dt><dd>{#if s.doi}<a href="https://doi.org/{s.doi}" rel="noopener noreferrer" target="_blank">{s.doi}</a>{:else}not stated{/if}</dd>
              <dt>licence</dt><dd>{s.license ?? 'not stated'}{s.redistribute === true ? ' (values may be served)' : ''}</dd>
              <dt>source</dt><dd>{s.source ?? 'not stated'}</dd>
            </dl>
          </section>

          <section class="panel files-panel" aria-labelledby="h-files" data-testid="files">
            <details class="fold">
              <summary><h2 id="h-files">Files</h2><span class="fsum">{allFiles.length} · {fmtSize(allFiles.reduce((a, f) => a + f.bytes, 0))}</span><span class="chev" aria-hidden="true">›</span></summary>
              <div class="fbody">
                <div class="hrow"><span class="muted small">sha256 under each file</span>
                  <Info label="About these files" align="start" testid="files-info"><span class="how">Each as atlas.json lists it, with its sha256 (under each file); a download is the file as stored (check it with <code>sha256sum</code>). The tables hold every public study’s values, not only this study’s.</span></Info></div>
                <div role="region" aria-label="Files of this study">
                  <ul class="files">
                    {#each d.files.shared as f (f.path)}{@render file(f, '')}{/each}
                  </ul>
                  {#each d.files.models as g (g.run_id)}
                    <details class="mfiles" data-testid="model-files-{g.run_id}">
                      <summary>Files of {g.run_id} <span class="muted">· {g.files.length} · also in its Model card</span></summary>
                      <ul class="files">
                        {#each g.files as f (f.path)}{@render file(f, `runs/${g.run_id}/`)}{/each}
                      </ul>
                    </details>
                  {/each}
                </div>
              </div>
            </details>
          </section>
        </aside>
      </div>

      <DataSources {atlas} bind:open={sources} sub="study {key}" studies={[key]} runs={d.models.map((r) => r.run_id)} networks={false}>
        <section class="ds" aria-labelledby="ds-prov" data-testid="provenance">
          <h3 id="ds-prov">Provenance of {key}</h3>
          <dl class="kv">
            <dt>data origin</dt><dd data-testid="prov-origin">{s.data_origin ?? 'not stated'}</dd>
            <dt>digitisation uncertainty (absolute)</dt><dd>{s.digitization_uncertainty_abs ?? 'not stated'}</dd>
            <dt>baseline note</dt><dd>{s.baseline_note ?? 'none'}</dd>
            <dt>stored by ChronosPTM API</dt><dd data-testid="prov-api">{s.stored_by_api ?? 'not stated'}</dd>
            <dt>derived (ptmcurve)</dt>
            <dd>
              {#if d.derived instanceof Error}derived/sources.json could not be read: {d.derived.message}
              {:else if d.sources.length}{#each d.sources as x, i (x.key)}{i ? '; ' : ''}source {x.key}{x.ptmcurve_version ? `, ptmcurve ${x.ptmcurve_version}` : ''}, from a ptmcurve {x.origin === 'gallery' ? 'gallery page' : 'bundle'}{/each}
              {:else}no ptmcurve source of this study{/if}
            </dd>
          </dl>
          <h4>Where the page’s values come from</h4>
          <p class="how">Each file is listed in atlas.json with its sha256, and read only after it matched it.</p>
          <ul class="from">
            {#each valueFiles(d.models.length) as x (x.path)}
              <li data-testid="value-file">{x.what}: <b>{x.path}</b><br /><span class="label">sha256</span> <span class="sha">{atlas.snap.entry(x.path)?.sha256 ?? 'not listed in atlas.json'}</span></li>
            {/each}
          </ul>
        </section>
        <section class="ds" aria-labelledby="ds-forge" data-testid="forge">
          <h3 id="ds-forge">ChronosForge record</h3>
          {#if d.forge instanceof Error}
            <p class="bad">forge/releases.json could not be read: {d.forge.message}</p>
          {:else if !d.releases.length}
            <p data-testid="forge-none">no ChronosForge release is linked to this study</p>
            <p class="how">ChronosForge’s study record has no licence: a release is in the snapshot only when the gather configuration links it to a study, under that study’s licence.</p>
          {:else}
            {#each d.releases as f, i (f.key)}{@render release(f, s.license, i)}{/each}
          {/if}
        </section>
      </DataSources>
    {/if}
  </div>
{:catch e}
  <div class="alert" role="alert">{(e as Error).message}</div>
{/await}

<style>
  /* the main column and a 360px aside; at narrow widths the aside goes under the main column */
  .study { max-width: 1312px; margin: 0 auto; padding-top: 20px; }
  .cols { display: grid; grid-template-columns: minmax(0, 1fr) 360px; gap: 40px; align-items: start; }
  .main { display: flex; flex-direction: column; gap: 24px; min-width: 0; }
  .side { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
  @media (max-width: 1180px) { .cols { grid-template-columns: minmax(0, 1fr); } }

  .head { margin: 0; }
  .head .title { min-width: 0; }
  .trow { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
  .head h1 { font-size: 28px; line-height: 1.2; margin: 0; letter-spacing: -0.01em; overflow-wrap: anywhere; }
  .lic { font-size: 12px; font-weight: 400; padding: 2px 9px; }
  .trow button { margin-left: auto; flex: none; border-radius: 8px; }
  .head .sub { margin: 6px 0 0; color: var(--atlas-ink-2); }
  .block { margin: 0; }
  .block h2 { font-size: 15px; font-weight: 600; margin: 0 0 8px; }
  .count { color: var(--atlas-ink-3); font-weight: 400; }
  .kv { grid-template-columns: max-content minmax(0, 1fr); gap: 7px 12px; font-size: var(--pkv-text-xs); }
  .kv dt { color: var(--atlas-ink-3); font-weight: 400; }
  .kv dd a { color: var(--atlas-accent); text-decoration: underline; text-underline-offset: 2px; }
  .how { margin: 0 0 var(--pkv-space-2); color: var(--atlas-ink-3); font-size: var(--pkv-text-xs); line-height: 1.45; overflow-wrap: anywhere; }
  .soft { color: var(--atlas-ink-2); }

  /* the models: a row each, its id, what it is, and its button at the end */
  .mrows { display: flex; flex-direction: column; gap: 8px; }
  .mrow { display: grid; grid-template-columns: 110px minmax(0, 1fr) auto; gap: 16px; align-items: center; padding: 12px 16px; background: var(--atlas-surface); border-radius: 12px; }
  .mrow h3 { margin: 0; font-size: 15px; font-weight: 700; overflow-wrap: anywhere; }
  .meta { min-width: 0; color: var(--atlas-ink-2); }
  .meta .line { margin: 0; font-size: var(--pkv-text-sm); overflow-wrap: anywhere; }
  .act { justify-self: end; max-width: 280px; }
  /* the primary button: filled with the accent */
  a.button.primary { display: inline-block; padding: 8px 16px; border-radius: 8px; background: var(--atlas-accent); color: var(--atlas-accent-ink); white-space: nowrap; }
  a.button.primary:hover { background: var(--atlas-accent); box-shadow: inset 0 0 0 2px var(--atlas-accent-ink); }
  .stored { margin: 0; font-size: var(--pkv-text-sm); color: var(--atlas-ink-2); }
  .stored a { color: var(--atlas-accent); font-weight: 700; }

  /* the entities measured: name, kind, its measured values over time (r1 and r2, as the column says), counts */
  .tbl { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: var(--pkv-text-sm); }
  .c-ent { width: 230px; }
  .c-kind { width: 90px; }
  .c-n { width: 64px; }
  .c-miss { width: 104px; }
  .tbl th, .tbl td { text-align: left; vertical-align: middle; padding: 7px 16px 7px 0; border-bottom: 1px solid var(--atlas-surface); }
  .tbl th { color: var(--atlas-ink-3); font-weight: 400; font-size: var(--pkv-text-xs); padding-top: 6px; padding-bottom: 6px; border-bottom-color: var(--atlas-border-strong); }
  .tbl .n { text-align: right; padding-right: 0; padding-left: 8px; font-variant-numeric: tabular-nums; color: var(--atlas-ink-2); }
  .tbl td.zero { color: var(--atlas-ink-3); }
  .tbl td:first-child a, .tbl .ename { color: var(--atlas-ink); font-weight: 600; }
  .tbl td:first-child a { text-decoration: underline; text-decoration-color: var(--atlas-border-strong); text-underline-offset: 3px; }
  .tbl td:first-child a:hover { color: var(--atlas-accent); text-decoration-color: currentColor; }
  .tbl .id { display: block; color: var(--atlas-ink-3); font-size: var(--pkv-text-xs); overflow-wrap: anywhere; }
  .fit, .none { color: var(--atlas-ink-3); font-size: var(--pkv-text-xs); }
  .sp svg { display: block; width: 100%; height: 24px; overflow: visible; }
  .sp path { fill: none; stroke: var(--atlas-meas); stroke-width: 1.6; stroke-linejoin: round; stroke-linecap: round; vector-effect: non-scaling-stroke; }
  .sp .muted { font-size: var(--pkv-text-xs); }
  button.link { margin-top: 6px; padding: 0; background: transparent; color: var(--atlas-accent); }
  button.link:hover { box-shadow: none; text-decoration: underline; text-underline-offset: 2px; }

  /* the aside's panels */
  .panel { background: var(--atlas-surface); border-radius: 14px; padding: 18px 20px; min-width: 0; }
  .panel h2 { font-size: var(--pkv-text-sm); font-weight: 600; margin: 0 0 10px; }
  .files-panel { padding: 0; }
  .fold > summary { display: flex; align-items: center; gap: 8px; padding: 16px 20px; cursor: pointer; list-style: none; border-radius: 14px; }
  .fold > summary::-webkit-details-marker { display: none; }
  .fold > summary h2 { margin: 0; }
  .fsum { margin-left: auto; color: var(--atlas-ink-3); font-size: var(--pkv-text-sm); font-variant-numeric: tabular-nums; }
  .chev { color: var(--atlas-ink-3); transition: transform 0.15s; }
  .fold[open] > summary .chev { transform: rotate(90deg); }
  .fbody { padding: 0 20px 16px; }
  .small { font-size: var(--pkv-text-xs); }

  /* the files: each with its kind, size and sha256 */
  .files { margin: 0; padding: 0; list-style: none; }
  .files li { padding: 5px 0; border-top: 1px solid var(--atlas-border); font-size: var(--pkv-text-sm); }
  .frow { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: 2px 10px; align-items: baseline; }
  .frow a { color: var(--atlas-accent); font-weight: 600; overflow-wrap: anywhere; }
  .kind { color: var(--atlas-ink-2); font-size: var(--pkv-text-xs); text-align: right; }
  .size { color: var(--atlas-ink-3); font-size: var(--pkv-text-xs); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .shaline { margin-top: 1px; color: var(--atlas-ink-2); font-family: ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace; font-size: 0.72rem; word-break: break-all; }
  .label { color: var(--atlas-ink-3); font-family: var(--pkv-font); font-size: var(--pkv-text-xs); }
  .mfiles { margin-top: 4px; border-top: 1px solid var(--atlas-border); }
  .mfiles summary { cursor: pointer; padding: 6px 0; font-size: var(--pkv-text-sm); font-weight: 600; }
  .mfiles summary .muted { font-weight: 400; }

  /* the study's own sections of its Data sources drawer, as the drawer's own look */
  .ds { display: flex; flex-direction: column; gap: 6px; }
  .ds h3 { margin: 0; font-size: 11px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--atlas-ink-3); }
  .ds h4 { margin: 4px 0 0; font-size: var(--pkv-text-sm); }
  .ds h5 { margin: 4px 0 0; font-size: var(--pkv-text-xs); color: var(--atlas-ink-2); }
  .ds .how { margin: 0; }
  .ds .kv { font-size: var(--pkv-text-xs); }
  .from, .steps, .plain { margin: 0; padding: 0; list-style: none; }
  .from li, .steps li { padding: 5px 0; border-top: 1px solid var(--atlas-border); font-size: var(--pkv-text-xs); overflow-wrap: anywhere; }
  .rel { display: flex; flex-direction: column; gap: 6px; padding-top: 4px; }
  .cmd, .more { display: block; margin-top: 2px; }
  .cmd { font-size: 0.72rem; overflow-wrap: anywhere; }
  .more { color: var(--atlas-ink-2); }
  .bad { margin: 0; color: var(--pkv-bad-ink); }
  .hrow { display: flex; align-items: baseline; gap: 6px; margin-bottom: 8px; }
  .hrow > h2 { margin-bottom: 0; }
  details.shaline > summary { cursor: pointer; display: inline; list-style: none; }
  details.shaline > summary::-webkit-details-marker { display: none; }
  details.shaline:not([open]) > .fsha { display: none; }
</style>
