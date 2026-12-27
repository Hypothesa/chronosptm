// A Svelte action: the element is set in the document's body, out of every ancestor's transform. A position: fixed
// element under a transformed one (the network band's zoom) is placed in that element, not in the window; the band's
// hover cards are placed in the window (netFrame.ts cardStyle). Its styles are global (atlas.css .net-card).
export function portal(node: HTMLElement): { destroy(): void } {
  document.body.append(node)
  return { destroy: () => node.remove() }
}
