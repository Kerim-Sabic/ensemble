/** Where the answers in this chat come from. Fills the stage. */
export function SourcesView({ chatId }: { chatId: string }) {
  return <div className="flex h-full min-h-0 items-center justify-center text-[13px] text-ink-3" data-chat={chatId}>No sources yet</div>
}
