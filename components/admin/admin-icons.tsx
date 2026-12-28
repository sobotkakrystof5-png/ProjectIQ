import {
  Bell, BookCheck, Bot, Building2, CalendarDays, CircleCheck, Flame, FileSignature, FileText, Inbox, Layers, ListChecks, Mail, Megaphone, Send,
  MessageSquarePlus, MessagesSquare, Mic, Video, PhoneCall, PhoneOutgoing, Timer, Receipt, Rocket, Sun, Tag, Target, Globe, UserCircle, Users, UsersRound, Wallet, FolderOpen,
  type LucideIcon,
} from 'lucide-react'
import type { NavIcon } from '@/lib/admin-nav'

const ICONS: Record<NavIcon, LucideIcon> = {
  today: Sun,
  projects: FolderOpen,
  done: CircleCheck,
  requests: MessageSquarePlus,
  inbox: Inbox,
  calendar: CalendarDays,
  calls: PhoneCall,
  contacts: Users,
  invoices: FileText,
  costs: Receipt,
  finance: Wallet,
  clients: Building2,
  news: Megaphone,
  personal: Layers,
  startup: Rocket,
  bell: Bell,
  profile: UserCircle,
  assistant: Bot,
  services: ListChecks,
  messages: MessagesSquare,
  voice: Mic,
  diary: BookCheck,
  offers: Tag,
  process: Timer,
  meetings: Video,
  coldCalling: PhoneOutgoing,
  warmCalls: Flame,
  contracts: FileSignature,
  ads: Target,
  sites: Globe,
  team: UsersRound,
  newsletter: Mail,
  mailing: Send,
}

export function NavGlyph({ name, size = 18 }: { name: NavIcon; size?: number }) {
  const Icon = ICONS[name]
  return <Icon size={size} strokeWidth={1.5} aria-hidden="true" />
}
