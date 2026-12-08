import * as React from "react";

/**
 * Filho de um `Slot` (`asChild`) com os próprios filhos já com `key`.
 *
 * O Slot do Radix clona o filho repassando `children` dentro das props. Quando o filho tem ícone e
 * texto (`<Link><Icon />VOLTAR</Link>`), esse array chega ao `Link` sem `key` e o React acusa
 * "Each child in a list should have a unique key" no `LinkComponent` — em toda página, porque a
 * barra lateral é feita disso. `Children.toArray` dá as chaves sem mudar o que é renderizado.
 */
export function withKeyedSlotChildren(child: React.ReactNode): React.ReactNode {
	if (!React.isValidElement<{ children?: React.ReactNode }>(child) || !Array.isArray(child.props.children)) return child;
	return React.cloneElement(child, undefined, ...React.Children.toArray(child.props.children));
}
