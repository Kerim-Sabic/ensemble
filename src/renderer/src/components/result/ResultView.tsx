/** What the chat made, to look at and to point at. Fills the stage. */
export function ResultView({ chatId }: { chatId: string }) {
  return <div className="flex h-full min-h-0 items-center justify-center text-[13px] text-ink-3" data-chat={chatId}>Nothing to show yet</div>
}
