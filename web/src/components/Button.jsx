import { Icon } from './Icon.jsx'

// icon names a line icon shown before the text. With iconOnly the text moves to aria-label and
// the tooltip, for tight spots like the header.
export function Button ({ kind = 'plain', small, block, icon, iconOnly, class: cls = '', type = 'button', children, ...rest }) {
  const c = ['btn', 'btn-' + kind, small && 'btn-small', block && 'btn-block', icon && 'btn-icon', iconOnly && 'btn-icon-only', cls].filter(Boolean).join(' ')
  if (iconOnly) {
    const label = rest['aria-label'] || (typeof children === 'string' ? children : undefined)
    return <button type={type} class={c} aria-label={label} title={rest.title || label} {...rest}><Icon name={icon} /></button>
  }
  return <button type={type} class={c} {...rest}>{icon && <Icon name={icon} />}{children}</button>
}
