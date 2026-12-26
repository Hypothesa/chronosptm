<script lang="ts">
  // The hover card of an edge of the network band: the model's weight as fitted (a parameter: the same on either of the
  // page's scales), and the evidence rows of the
  // snapshot's network that join the edge's two entities (evidence.ts), each with its evidence class, source database
  // and version, reference and licence, as stored. A field the row leaves empty says so; nothing is filled in.
  import type { Edge as NetEdge } from '../data/types'
  import { fmtNum } from '../plots/segments'
  import type { Edge, Node } from './graph'

  let { edge, from, to, rows, place, id }: {
    edge: Edge
    from: Node | undefined
    to: Node | undefined
    /** the evidence rows (evidence.ts EvidenceLookup) */
    rows: Promise<NetEdge[]>
    /** the card's position in the drawing (netFrame.ts cardStyle) */
    place: string
    id?: string
  } = $props()

  const name = (n: Node | undefined, key: string) => (n ? (n.label ?? n.id) : key)
  const KIND: Record<Edge['kind'], string> = { 'kinase-site': 'kinase → site', 'tf-gene': 'TF → gene', translation: 'mRNA → protein', 'site-of': 'site of the protein' }
  const stated = (v: string | null) => v ?? 'not stated'
</script>

<div class="net-card" role="tooltip" {id} style={place} data-testid="net-edge-card">
  <h5>{name(from, edge.from)} → {name(to, edge.to)} <span class="kind">{KIND[edge.kind]}</span></h5>
  <table>
    <tbody>
      <tr>
        <td>weight</td>
        {#if edge.param === null}
          <td>none: this edge has no parameter in the model</td>
        {:else}
          <!-- a parameter of the model, not a curve: the same whatever the page's scale -->
          <td>{edge.value === null ? 'no value' : fmtNum(edge.value)} as fitted <span class="param">({edge.param}; a parameter, on no curve's scale)</span></td>
        {/if}
      </tr>
    </tbody>
  </table>
  <div class="sub">Evidence</div>
  {#await rows}
    <p class="muted">Reading the evidence…</p>
  {:then found}
    {#each found as r, i (i)}
      <div class="row">
        <p><b>{r.source_id} {r.edge_type ?? '(edge type not stated)'} {r.target_id}</b> <span class="param">{r.network_key}</span></p>
        <table>
          <tbody>
            <tr><td>evidence class</td><td>{stated(r.evidence_class)}</td></tr>
            <tr><td>source</td><td>{r.source_db === null ? 'not stated' : `${r.source_db} ${r.db_version ?? '(version not stated)'}`}</td></tr>
            <tr><td>reference</td><td>{stated(r.reference)}</td></tr>
            <tr><td>licence</td><td>{stated(r.licence)}</td></tr>
          </tbody>
        </table>
      </div>
    {:else}
      <p>no evidence row in this snapshot</p>
    {/each}
  {:catch e}
    <p role="alert">{(e as Error).message}</p>
  {/await}
</div>
