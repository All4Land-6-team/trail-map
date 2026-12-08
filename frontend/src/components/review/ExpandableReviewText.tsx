import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'

type ExpandableReviewTextProps = {
  text: string
  className?: string
}

/**
 * 두 줄까지만 보여 주고, 넘쳐서 "…"로 잘린 글은 눌러서 펼치고 다시 눌러서 접는다.
 * 잘리지 않는 짧은 글은 평범한 문단으로 둔다.
 */
export function ExpandableReviewText({ text, className = '' }: ExpandableReviewTextProps) {
  const ref = useRef<HTMLParagraphElement>(null)
  const [expanded, setExpanded] = useState(false)
  const [overflowing, setOverflowing] = useState(false)

  useLayoutEffect(() => {
    const element = ref.current
    if (!element || expanded) return
    const measure = () => setOverflowing(element.scrollHeight > element.clientHeight + 1)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [text, expanded])

  const toggle = () => setExpanded(value => !value)
  const onKeyDown = (event: KeyboardEvent<HTMLParagraphElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    toggle()
  }
  const interactive = overflowing || expanded
  const classes = ['af-expandable-review', expanded ? 'af-expandable-review--expanded' : '', interactive ? 'af-expandable-review--interactive' : '', className]
    .filter(Boolean).join(' ')

  return <p ref={ref} className={classes}
    {...(interactive ? {
      role: 'button', tabIndex: 0, 'aria-expanded': expanded,
      'aria-label': expanded ? undefined : `${text} (후기 펼치기)`,
      title: expanded ? '접기' : '전체 보기',
      onClick: toggle, onKeyDown,
    } : {})}>{text}</p>
}
