"use client"

/**
 * Central icon registry for webdevarif.
 *
 * Why this file exists:
 *   1. Swapping a glyph (e.g. changing the dashboard icon site-wide) is a
 *      one-line change.
 *   2. Single icon-library surface for the whole monorepo — apps/web,
 *      @kit/ui primitives, and any future package use the same set.
 *   3. Consumers get clean named React components compatible with the
 *      former Lucide API (just `className` / `size`).
 *
 * Usage:
 *   import { DashboardIcon, MapPinIcon } from "@kit/ui/icons"
 *   <DashboardIcon className="size-4" />
 */

import {
  Activity03Icon,
  AlertCircleIcon,
  ArrowDown01Icon,
  ArrowLeft01Icon,
  ArrowRight01Icon,
  ArrowUp01Icon,
  BarChartIcon as BarChartIconRaw,
  ArrowUpRight01Icon,
  BookOpen01Icon,
  Briefcase01Icon,
  Building01Icon,
  Call02Icon,
  Cancel01Icon,
  CheckmarkCircleIcon,
  CircleArrowUp01Icon,
  ClipboardIcon as ClipboardIconRaw,
  Clock01Icon,
  CodeIcon as CodeIconRaw,
  CursorPointer01Icon,
  DashboardCircleIcon,
  DashboardSpeedIcon,
  Edit01Icon,
  File01Icon,
  GlobeIcon as GlobeIconRaw,
  Home01Icon,
  InformationCircleIcon,
  Link01Icon,
  Loading01Icon,
  Logout01Icon,
  MagicWand01Icon,
  Megaphone01Icon,
  Menu01Icon,
  Mic01Icon,
  MicOff01Icon,
  MobileNavigator01Icon,
  MoreHorizontalIcon as MoreHorizontalIconRaw,
  PlusSignIcon,
  Rocket02Icon,
  Search01Icon,
  Sent02Icon,
  Settings01Icon,
  Share01Icon,
  ShoppingCart01Icon,
  SparklesIcon as SparklesIconRaw,
  StarIcon as StarIconRaw,
  Store01Icon,
  StoreLocation01Icon,
  TaskDone01Icon,
  Target01Icon,
  TestTube01Icon,
  Tick01Icon,
  Triangle01Icon,
  Video01Icon,
  VolumeHighIcon,
  VolumeOffIcon,
  TextBoldIcon,
  TextItalicIcon,
  TextStrikethroughIcon,
  TextUnderlineIcon,
  Heading01Icon,
  Heading02Icon,
  LeftToRightListBulletIcon,
  LeftToRightListNumberIcon,
  QuoteDownIcon,
  SourceCodeIcon,
  ImageAdd01Icon,
  Image01Icon,
  ArrowTurnBackwardIcon,
  ArrowTurnForwardIcon,
  MinusSignIcon,
  PencilEdit02Icon,
  Copy01Icon,
  Delete02Icon,
  Diamond01Icon,
  FileImportIcon,
  Road01Icon,
  Note01Icon,
  Flag02Icon,
  DragDropVerticalIcon,
  Attachment02Icon,
  CloudUploadIcon,
  Invoice03Icon,
  Wallet01Icon,
  Tag01Icon,
  Calendar03Icon,
  CheckmarkCircle02Icon,
  Timer02Icon,
  PlayIcon,
  UserGroupIcon,
  Mail01Icon,
  RefreshIcon,
  PlugSocketIcon,
  KanbanIcon,
  ChartLineData01Icon,
  ChartIncreaseIcon,
  Analytics01Icon,
  CheckmarkBadge01Icon,
  Unlink01Icon,
  Task01Icon,
  UserAdd01Icon,
  Settings02Icon,
  DashboardSquare01Icon,
  Alert02Icon,
  Edit02Icon,
  UserIcon,
  Globe02Icon,
  MailSend01Icon,
  UnfoldMoreIcon,
  ImageUpload01Icon,
  Layers01Icon,
} from "@hugeicons/core-free-icons"
import {
  HugeiconsIcon,
  type IconSvgElement,
} from "@hugeicons/react"
import type { ComponentProps, SVGProps } from "react"

type HugeProps = ComponentProps<typeof HugeiconsIcon>

export type IconComponentProps = SVGProps<SVGSVGElement> & {
  size?: HugeProps["size"]
  strokeWidth?: HugeProps["strokeWidth"]
}

/** Create a drop-in React component from a HugeIcons data object. */
function createIcon(icon: IconSvgElement) {
  function Icon(props: IconComponentProps) {
    return (
      <HugeiconsIcon
        icon={icon}
        {...(props as Omit<HugeProps, "icon">)}
      />
    )
  }
  return Icon
}

/** Type-only alias for components that take an icon-as-prop. */
export type IconComponent = ReturnType<typeof createIcon>

// ─── Navigation / structure ───────────────────────────────────────────
export const DashboardIcon = createIcon(DashboardCircleIcon)
export const HomeIcon = createIcon(Home01Icon)
export const LibraryIcon = createIcon(BookOpen01Icon)
export const SearchIcon = createIcon(Search01Icon)
export const SettingsIcon = createIcon(Settings01Icon)
export const MenuIcon = createIcon(Menu01Icon)
export const ChevronDownIcon = createIcon(ArrowDown01Icon)
export const ChevronUpIcon = createIcon(ArrowUp01Icon)
export const ChevronLeftIcon = createIcon(ArrowLeft01Icon)
export const ChevronRightIcon = createIcon(ArrowRight01Icon)
export const CloseIcon = createIcon(Cancel01Icon)
export const PlusIcon = createIcon(PlusSignIcon)
export const CheckIcon = createIcon(Tick01Icon)
export const MoreHorizontalIcon = createIcon(MoreHorizontalIconRaw)

// ─── Lead Generation ──────────────────────────────────────────────────
export const MapPinIcon = createIcon(StoreLocation01Icon)
export const StoreIcon = createIcon(Store01Icon)
export const ShoppingCartIcon = createIcon(ShoppingCart01Icon)
export const FileTextIcon = createIcon(File01Icon)
export const ClipboardIcon = createIcon(ClipboardIconRaw)

// ─── Web & Digital ────────────────────────────────────────────────────
export const GlobeIcon = createIcon(GlobeIconRaw)
export const GaugeIcon = createIcon(DashboardSpeedIcon)
export const SmartphoneIcon = createIcon(MobileNavigator01Icon)
export const CodeIcon = createIcon(CodeIconRaw)

// ─── CRO ──────────────────────────────────────────────────────────────
export const MousePointerIcon = createIcon(CursorPointer01Icon)
export const BeakerIcon = createIcon(TestTube01Icon)
export const ActivityIcon = createIcon(Activity03Icon)
export const TargetIcon = createIcon(Target01Icon)
export const CircleArrowUpIcon = createIcon(CircleArrowUp01Icon)
export const LinkIcon = createIcon(Link01Icon)

// ─── Voice / chat ─────────────────────────────────────────────────────
export const MicIcon = createIcon(Mic01Icon)
export const MicOffIcon = createIcon(MicOff01Icon)
export const SendIcon = createIcon(Sent02Icon)
export const VolumeIcon = createIcon(VolumeHighIcon)
export const VolumeOffIcon2 = createIcon(VolumeOffIcon)
export const VideoIcon = createIcon(Video01Icon)

// ─── Strategy & AI ────────────────────────────────────────────────────
export const NetworkIcon = createIcon(Briefcase01Icon)
export const ListChecksIcon = createIcon(TaskDone01Icon)
export const MegaphoneIcon = createIcon(Megaphone01Icon)
export const FileEditIcon = createIcon(Edit01Icon)
export const BarChartIcon = createIcon(BarChartIconRaw)
export const SparklesIcon = createIcon(SparklesIconRaw)
export const MagicWandIcon = createIcon(MagicWand01Icon)
export const RocketIcon = createIcon(Rocket02Icon)

// ─── User actions ─────────────────────────────────────────────────────
export const LogoutIcon = createIcon(Logout01Icon)
export const ShareIcon = createIcon(Share01Icon)

// ─── Status / feedback ────────────────────────────────────────────────
export const SuccessIcon = createIcon(CheckmarkCircleIcon)
export const ErrorIcon = createIcon(AlertCircleIcon)
export const WarningIcon = createIcon(Triangle01Icon)
export const InfoIcon = createIcon(InformationCircleIcon)
export const LoadingIcon = createIcon(Loading01Icon)

// ─── Data atoms (tables, cards) ───────────────────────────────────────
export const StarIcon = createIcon(StarIconRaw)
export const BuildingIcon = createIcon(Building01Icon)
export const ClockIcon = createIcon(Clock01Icon)
export const PhoneIcon = createIcon(Call02Icon)
export const ExternalLinkIcon = createIcon(ArrowUpRight01Icon)

// ─── Text editor toolbar / client tracker ────────────────
export const BoldIcon = createIcon(TextBoldIcon)
export const ItalicIcon = createIcon(TextItalicIcon)
export const StrikethroughIcon = createIcon(TextStrikethroughIcon)
export const UnderlineIcon = createIcon(TextUnderlineIcon)
export const HeadingOneIcon = createIcon(Heading01Icon)
export const HeadingTwoIcon = createIcon(Heading02Icon)
export const BulletListIcon = createIcon(LeftToRightListBulletIcon)
export const NumberedListIcon = createIcon(LeftToRightListNumberIcon)
export const QuoteIcon = createIcon(QuoteDownIcon)
export const CodeBlockIcon = createIcon(SourceCodeIcon)
export const LinkChainIcon = createIcon(Link01Icon)
export const ImageAddIcon = createIcon(ImageAdd01Icon)
export const ImageIcon = createIcon(Image01Icon)
export const UndoIcon = createIcon(ArrowTurnBackwardIcon)
export const RedoIcon = createIcon(ArrowTurnForwardIcon)
export const DividerIcon = createIcon(MinusSignIcon)
export const EditIcon = createIcon(PencilEdit02Icon)
export const TrashIcon = createIcon(Delete02Icon)
export const FlagIcon = createIcon(Flag02Icon)
export const RoadmapIcon = createIcon(Road01Icon)
export const NoteIcon = createIcon(Note01Icon)
export const CopyIcon = createIcon(Copy01Icon)
export const ReleaseIcon = createIcon(Diamond01Icon)
export const ImportIcon = createIcon(FileImportIcon)
export const GripIcon = createIcon(DragDropVerticalIcon)
export const PaperclipIcon = createIcon(Attachment02Icon)
export const UploadIcon = createIcon(CloudUploadIcon)
export const InvoiceIcon = createIcon(Invoice03Icon)
export const WalletIcon = createIcon(Wallet01Icon)
export const TagIcon = createIcon(Tag01Icon)
export const CalendarIcon = createIcon(Calendar03Icon)
export const CheckCircleIcon = createIcon(CheckmarkCircle02Icon)
export const CancelIcon = createIcon(Cancel01Icon)
export const TimerIcon = createIcon(Timer02Icon)
export const PlayGlyphIcon = createIcon(PlayIcon)

// ── CRM (workspaces, calendar, channels, outreach) ───────────────────
export const UsersIcon = createIcon(UserGroupIcon)
export const UserPlusIcon = createIcon(UserAdd01Icon)
export const PersonIcon = createIcon(UserIcon)
export const MailIcon = createIcon(Mail01Icon)
export const MailSendIcon = createIcon(MailSend01Icon)
export const CallIcon = createIcon(Call02Icon)
export const ReloadIcon = createIcon(RefreshIcon)
export const PlugIcon = createIcon(PlugSocketIcon)
export const UnlinkIcon = createIcon(Unlink01Icon)
export const BoardIcon = createIcon(KanbanIcon)
export const ChartLineIcon = createIcon(ChartLineData01Icon)
export const TrendUpIcon = createIcon(ChartIncreaseIcon)
export const AnalyticsIcon = createIcon(Analytics01Icon)
export const VerifiedIcon = createIcon(CheckmarkBadge01Icon)
export const CalendarGridIcon = createIcon(Calendar03Icon)
export const TaskIcon = createIcon(Task01Icon)
export const PublishIcon = createIcon(Sent02Icon)
export const ArrowRightIcon = createIcon(ArrowRight01Icon)
export const ArrowUpRightIcon = createIcon(ArrowUpRight01Icon)
export const PictureIcon = createIcon(Image01Icon)
export const GearIcon = createIcon(Settings02Icon)
export const OverviewIcon = createIcon(DashboardSquare01Icon)
export const BriefcaseIcon = createIcon(Briefcase01Icon)
export const AlertIcon = createIcon(Alert02Icon)
export const DoneIcon = createIcon(CheckmarkCircle02Icon)
export const PencilIcon = createIcon(Edit02Icon)
export const RemoveIcon = createIcon(Delete02Icon)
export const WebIcon = createIcon(Globe02Icon)
export const TimeIcon = createIcon(Clock01Icon)
export const SwitcherIcon = createIcon(UnfoldMoreIcon)
export const ImageUploadIcon = createIcon(ImageUpload01Icon)
export const LayersIcon = createIcon(Layers01Icon)
