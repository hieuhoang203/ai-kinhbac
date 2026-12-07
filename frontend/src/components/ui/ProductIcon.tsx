import {
  Bot,
  Cpu,
  Headphones,
  Package,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Zap,
} from "lucide-react";

export type ProductIconKey =
  | "cpu"
  | "bot"
  | "headphones"
  | "zap"
  | "shield"
  | "package"
  | "sparkles"
  | "smartphone";

interface ProductIconProps {
  iconKey: ProductIconKey;
  size?: number;
}

export function ProductIcon({ iconKey, size = 44 }: ProductIconProps) {
  const props = {
    size,
    strokeWidth: 1.75,
    color: "#4ade80",
    style: { filter: "drop-shadow(0 0 14px rgba(34, 197, 94, 0.55))" },
  };

  switch (iconKey) {
    case "bot":
      return <Bot {...props} />;
    case "cpu":
      return <Cpu {...props} />;
    case "headphones":
      return <Headphones {...props} />;
    case "zap":
      return <Zap {...props} />;
    case "shield":
      return <ShieldCheck {...props} />;
    case "sparkles":
      return <Sparkles {...props} />;
    case "smartphone":
      return <Smartphone {...props} />;
    default:
      return <Package {...props} />;
  }
}
