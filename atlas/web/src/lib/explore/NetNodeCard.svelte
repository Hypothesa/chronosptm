<script lang="ts">
  // The hover card of a node of the network band (netFrame.ts nodeCard): its values at t, ▲ or ▼ against as fitted,
  // never a difference.
  import type { NodeCard } from './netFrame'

  let { card, place, id }: { card: NodeCard; place: string; id: string } = $props()
</script>

<div class="net-card" role="tooltip" {id} style={place} data-testid="net-node-card">
  <h5>{card.title} <span class="kind">{card.kind}</span></h5>
  {#if card.scale}<p class="scale" data-testid="net-card-scale">{card.scale}</p>{/if}
  <table>
    <tbody>
      {#each card.rows as r (r.label)}
        <tr>
          <td>{r.label}</td>
          <td class="num">{r.value}{#if r.dir}<span class={r.dir > 0 ? 'up' : 'down'} role="img" aria-label={r.dir > 0 ? 'higher than as fitted' : 'lower than as fitted'}>{r.dir > 0 ? '▲' : '▼'}</span>{/if}</td>
        </tr>
      {/each}
    </tbody>
  </table>
</div>
