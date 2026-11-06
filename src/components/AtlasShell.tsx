import Link from "next/link";

export function AtlasShell({
  children,
  eyebrow = "Heritage in 3D",
}: {
  children: React.ReactNode;
  eyebrow?: string;
}) {
  return (
    <div className="min-h-screen bg-[#f7f8f5] text-[#17211b]">
      <header className="border-b border-[#dce4dc] bg-[#f7f8f5]/95">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5 sm:px-8">
          <Link href="/" className="flex items-center gap-3" aria-label="Atlas Lite home">
            <span className="grid size-10 place-items-center rounded-2xl bg-[#1f5c4d] text-lg font-bold text-white shadow-sm">
              A
            </span>
            <span>
              <span className="block text-lg font-bold tracking-tight">Atlas Lite</span>
              <span className="block text-xs font-medium uppercase tracking-[0.18em] text-[#6d7f73]">
                {eyebrow}
              </span>
            </span>
          </Link>
          <Link
            href="/scan"
            className="rounded-full px-4 py-2 text-sm font-semibold text-[#1f5c4d] transition hover:bg-[#e6f0eb]"
          >
            Scan a place
          </Link>
        </div>
      </header>
      {children}
    </div>
  );
}

export function PrimaryButton({
  children,
  type = "button",
  disabled = false,
  onClick,
}: {
  children: React.ReactNode;
  type?: "button" | "submit";
  disabled?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className="min-h-14 w-full rounded-2xl bg-[#1f5c4d] px-5 py-4 text-base font-bold text-white shadow-[0_8px_20px_rgba(31,92,77,0.18)] transition hover:bg-[#174a3e] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
    >
      {children}
    </button>
  );
}

export function StatusNotice({
  children,
  tone = "error",
}: {
  children: React.ReactNode;
  tone?: "error" | "info" | "success";
}) {
  const styles = {
    error: "border-[#efc8c0] bg-[#fff3f0] text-[#8f3428]",
    info: "border-[#c9dbe4] bg-[#eff7fa] text-[#24566a]",
    success: "border-[#c3dfcf] bg-[#eef9f1] text-[#28613d]",
  };
  return <div className={`rounded-2xl border px-4 py-3 text-sm ${styles[tone]}`}>{children}</div>;
}
