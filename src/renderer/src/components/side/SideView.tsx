/** A question on the side: it knows the chat and does not disturb the work. Fills the stage. */
export function SideView({ chatId }: { chatId: string }) {
  return <div className="flex h-full min-h-0 items-center justify-center text-[13px] text-ink-3" data-chat={chatId}>Ask something on the side</div>
}
