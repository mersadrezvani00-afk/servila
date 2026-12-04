export function StaffBrand({ className = "" }: { className?: string }) {
  return (
    <div className={`brand ${className}`}>
      <img className="brand-wordmark" src="/icons/servila-fa.svg" alt="سرویلا" width={516} height={123} />
      <span className="brand-sub">همراه رستوران</span>
    </div>
  );
}
