import { useMemo } from 'preact/hooks'
import { Icon } from './Icon.jsx'
import { tipProps } from './tip.js'

// icon names a line icon shown before the text. With iconOnly the text moves to aria-label,
// and a long press shows it (or tip, when the spoken label is longer), for tight spots like the header.
export function Button ({ kind = 'plain', small, block, icon, iconOnly, tip: tipText, class: cls = '', type = 'button', children, ...rest }) {
  const c = ['btn', 'btn-' + kind, small && 'btn-small', block && 'btn-block', icon && 'btn-icon', iconOnly && 'btn-icon-only', cls].filter(Boolean).join(' ')
  const label = iconOnly ? (rest['aria-label'] || (typeof children === 'string' ? children : '')) : ''
  const shown = tipText || label
  const tip = useMemo(() => (shown ? tipProps(shown) : null), [shown])
  if (iconOnly) {
    return <button type={type} class={c} aria-label={label} {...tip} {...rest}><Icon name={icon} /></button>
  }
  return <button type={type} class={c} {...rest}>{icon && <Icon name={icon} />}{children}</button>
}
