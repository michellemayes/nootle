/** The accent glow behind the top of a page. `height` is a Tailwind height class. */
export function HeroGlow({
  height,
  strength = 18,
  size = "55% 50%",
  parallax,
}: {
  height: string;
  strength?: number;
  size?: string;
  parallax?: boolean;
}) {
  return (
    <div
      aria-hidden="true"
      {...(parallax && { "data-parallax": true })}
      className={`absolute inset-x-0 top-0 -z-10 ${height}`}
      style={{
        background: `radial-gradient(${size} at 50% 0%, color-mix(in srgb, var(--color-accent) ${strength}%, transparent), transparent 70%)`,
      }}
    />
  );
}
