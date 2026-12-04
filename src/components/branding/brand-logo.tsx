import Image from "next/image";

const wordmarks = {
  fa: { alt: "سرویلا", width: 516, height: 123 },
  en: { alt: "Servila", width: 524, height: 117 },
} as const;

export function BrandLogo({
  language = "fa",
  className,
  decorative = false,
}: {
  language?: keyof typeof wordmarks;
  className?: string;
  decorative?: boolean;
}) {
  const { alt, width, height } = wordmarks[language];

  return (
    <Image
      alt={decorative ? "" : alt}
      className={className}
      height={height}
      src={`/branding/servila-${language}.svg`}
      width={width}
      unoptimized
    />
  );
}
