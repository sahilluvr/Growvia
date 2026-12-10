/** Facebook, Instagram and WhatsApp connections are in beta until Meta approves Growvia's app. */
export function MetaBeta() {
  return (
    <p className="mb-4 rounded-xl border border-line bg-mist px-4 py-2.5 text-[13px] text-stone-600" data-testid="meta-beta">
      <span className="mr-1.5 rounded bg-ink px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-lime">Beta</span>
      Facebook, Instagram and WhatsApp are in beta while Meta reviews our app. If connecting doesn&apos;t work for your account yet, email us and we&apos;ll set it up with you.
    </p>
  );
}
