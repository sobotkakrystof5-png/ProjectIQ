'use client'

import { useState, type ComponentProps } from 'react'
import dynamic from 'next/dynamic'
import type { MeetingDialog as Dialog } from './meeting-form'

const Loaded = dynamic(() => import('./meeting-form').then((mod) => mod.MeetingDialog), { ssr: false })

/** Formulář schůzky, který se stáhne až s prvním otevřením (R-224). Po zavření zůstává, ať doběhne animace i „Zpět“. */
export function MeetingDialog(props: ComponentProps<typeof Dialog>) {
  const [opened, setOpened] = useState(props.open)
  if (props.open && !opened) setOpened(true)
  return opened ? <Loaded {...props} /> : null
}
