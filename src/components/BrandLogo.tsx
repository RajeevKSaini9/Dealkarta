const LOGO_URL =
  '/assets/aistudio/WhatsApp_Image_2026-12-27_at_13.15.20__1__9db133fc.jpeg';

const W = 1599;
const H = 836;
const CROPS = {
  mark: { x: 615, y: 172, w: 404, h: 347 }, // DK emblem only
  full: { x: 485, y: 170, w: 672, h: 491 }, // emblem + DEALKARTA + tagline
};

interface BrandLogoProps {
  variant?: keyof typeof CROPS;
  className?: string;
}

export function BrandLogo({ variant = 'mark', className = 'h-10' }: BrandLogoProps) {
  const c = CROPS[variant];
  return (
    <span
      role="img"
      aria-label="DealKarta — Real Estate Freelancer Portal"
      className={`block shrink-0 bg-no-repeat ${className}`}
      style={{
        aspectRatio: `${c.w} / ${c.h}`,
        backgroundImage: `url("${LOGO_URL}")`,
        backgroundSize: `${(W / c.w) * 100}% ${(H / c.h) * 100}%`,
        backgroundPosition: `${(c.x / (W - c.w)) * 100}% ${(c.y / (H - c.h)) * 100}%`,
      }}
    />
  );
}

interface BrandLockupProps {
  light?: boolean;
  onClick?: () => void;
}

export function BrandLockup({ light = false, onClick }: BrandLockupProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex shrink-0 items-center gap-2.5 text-left"
    >
      <span
        className={`flex items-center justify-center rounded-xl transition-transform duration-200 group-hover:scale-[1.03] ${
          light ? 'bg-white p-1' : 'bg-white'
        }`}
      >
        <BrandLogo variant="mark" className="h-10" />
      </span>
      <span className="leading-none">
        <span className="block whitespace-nowrap font-display text-lg font-extrabold tracking-wide bg-gradient-to-b from-[#F5D061] via-[#C9971A] to-[#8A6A12] bg-clip-text text-transparent">
          DEALKARTA<sup className="ml-0.5 text-[9px] text-[#C9971A]">™</sup>
        </span>
        <span
          className={`mt-0.5 block whitespace-nowrap text-[10px] font-medium ${
            light ? 'text-slate-400' : 'text-slate-500'
          }`}
        >
          Real estate freelancer portal
        </span>
      </span>
    </button>
  );
}
