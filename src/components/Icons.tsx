import React from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Check,
  ChevronDown,
  Clock,
  Cloud,
  Copy,
  Cpu,
  Download,
  Eye,
  Info,
  Keyboard,
  Layers,
  Lightbulb,
  Lock,
  Menu,
  MessageSquareText,
  PanelRightClose,
  Pause,
  Play,
  Plus,
  RotateCcw,
  ScrollText,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X
} from 'lucide-react';

interface IconProps {
  size?: number;
  className?: string;
}

const iconProps = (size: number, className?: string) => ({
  size,
  strokeWidth: 1.85,
  'aria-hidden': true as const,
  focusable: 'false' as const,
  className
});

export const IconBenchmark: React.FC<IconProps> = ({ size = 16, className }) => (
  <BarChart3 {...iconProps(size, className)} />
);

export const IconDownload: React.FC<IconProps> = ({ size = 16, className }) => (
  <Download {...iconProps(size, className)} />
);

export const IconPause: React.FC<IconProps> = ({ size = 16, className }) => (
  <Pause {...iconProps(size, className)} />
);

export const IconPlay: React.FC<IconProps> = ({ size = 16, className }) => (
  <Play {...iconProps(size, className)} />
);

export const IconAlert: React.FC<IconProps> = ({ size = 16, className }) => (
  <AlertTriangle {...iconProps(size, className)} />
);

export const IconLock: React.FC<IconProps> = ({ size = 15, className }) => (
  <Lock {...iconProps(size, className)} />
);

export const IconRules: React.FC<IconProps> = ({ size = 16, className }) => (
  <ScrollText {...iconProps(size, className)} />
);

export const IconMessage: React.FC<IconProps> = ({ size = 15, className }) => (
  <MessageSquareText {...iconProps(size, className)} />
);

export const IconCloud: React.FC<IconProps> = ({ size = 15, className }) => (
  <Cloud {...iconProps(size, className)} />
);

export const IconKeyboard: React.FC<IconProps> = ({ size = 16, className }) => (
  <Keyboard {...iconProps(size, className)} />
);

export const IconSearch: React.FC<IconProps> = ({ size = 15, className }) => (
  <Search {...iconProps(size, className)} />
);

export const IconCheck: React.FC<IconProps> = ({ size = 15, className }) => (
  <Check {...iconProps(size, className)} />
);

export const IconClose: React.FC<IconProps> = ({ size = 16, className }) => (
  <X {...iconProps(size, className)} />
);

export const IconChevron: React.FC<IconProps> = ({ size = 16, className }) => (
  <ChevronDown {...iconProps(size, className)} />
);

export const IconInfo: React.FC<IconProps> = ({ size = 15, className }) => (
  <Info {...iconProps(size, className)} />
);

export const IconCopy: React.FC<IconProps> = ({ size = 16, className }) => (
  <Copy {...iconProps(size, className)} />
);

export const IconClock: React.FC<IconProps> = ({ size = 14, className }) => (
  <Clock {...iconProps(size, className)} />
);

export const IconCpu: React.FC<IconProps> = ({ size = 14, className }) => (
  <Cpu {...iconProps(size, className)} />
);

export const IconLightbulb: React.FC<IconProps> = ({ size = 14, className }) => (
  <Lightbulb {...iconProps(size, className)} />
);

export const IconShieldAlert: React.FC<IconProps> = ({ size = 16, className }) => (
  <ShieldAlert {...iconProps(size, className)} />
);

export const IconShieldCheck: React.FC<IconProps> = ({ size = 15, className }) => (
  <ShieldCheck {...iconProps(size, className)} />
);

export const IconSparkles: React.FC<IconProps> = ({ size = 15, className }) => (
  <Sparkles {...iconProps(size, className)} />
);

export const IconRotate: React.FC<IconProps> = ({ size = 15, className }) => (
  <RotateCcw {...iconProps(size, className)} />
);

export const IconTrash: React.FC<IconProps> = ({ size = 15, className }) => (
  <Trash2 {...iconProps(size, className)} />
);

export const IconPlus: React.FC<IconProps> = ({ size = 15, className }) => (
  <Plus {...iconProps(size, className)} />
);

export const IconUpload: React.FC<IconProps> = ({ size = 15, className }) => (
  <Upload {...iconProps(size, className)} />
);

export const IconLayers: React.FC<IconProps> = ({ size = 15, className }) => (
  <Layers {...iconProps(size, className)} />
);

export const IconMenu: React.FC<IconProps> = ({ size = 18, className }) => (
  <Menu {...iconProps(size, className)} />
);

export const IconPanelRightClose: React.FC<IconProps> = ({ size = 16, className }) => (
  <PanelRightClose {...iconProps(size, className)} />
);

export const IconActivity: React.FC<IconProps> = ({ size = 15, className }) => (
  <Activity {...iconProps(size, className)} />
);

export const IconEye: React.FC<IconProps> = ({ size = 14, className }) => (
  <Eye {...iconProps(size, className)} />
);
