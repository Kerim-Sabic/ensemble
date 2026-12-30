// "Show this as": a reply in another form, asked for in plain words. It writes one sentence into the message box and
// sends nothing. The forms the reply lends itself to come first; picking another one changes the sentence, picking
// the same one again takes it out.
import { ChartNoAxesColumn, Calculator, ListOrdered, MessageCircleQuestion, Scale, Shapes, Table2, Workflow, type LucideIcon } from 'lucide-react'
import { FORMS, named, suits, type AnswerForm, type FormId } from '@shared/iui-forms'
import { agentKey, useStore } from '@/store'
import { IconButton, Menu, MenuItem, MenuLabel, MenuSeparator } from '../ui'
import { IuiContext, usePassage } from './kit'

export const FORM_ICON: Record<FormId, LucideIcon> = { compare: Scale, table: Table2, chart: ChartNoAxesColumn, calc: Calculator, steps: ListOrdered, diagram: Workflow, form: MessageCircleQuestion }

function Forms({ id, text, by }: { id: string; text: string; by?: string }) {
  const passage = usePassage('show-as')
  // "that" only for the newest answer in the conversation; an earlier one is named by its first words.
  const newest = useStore((s) => {
    const all = (by && s.chatId && s.items[agentKey(s.chatId, by)]) || []
    return all.findLast((i) => i.kind === 'assistant' && !!i.text.trim())?.id === id
  })
  const what = newest ? 'that' : named(text)
  const first = suits(text)
  const row = (f: AnswerForm) => {
    const Icon = FORM_ICON[f.id]
    const words = f.show!(what)
    const on = passage.there && passage.said === words
    return (
      <MenuItem key={f.id} icon={<Icon className="size-[15px]" strokeWidth={1.75} />} checked={on} hint={f.hint} onSelect={() => (on ? passage.take() : passage.put(words))}>
        {f.label}
      </MenuItem>
    )
  }
  const all = FORMS.filter((f) => f.show)
  const rest = all.filter((f) => !first.includes(f.id))
  return (
    <>
      <MenuLabel>Show this as</MenuLabel>
      {first.map((k) => row(all.find((f) => f.id === k)!))}
      {first.length > 0 && rest.length > 0 && <MenuSeparator />}
      {rest.map(row)}
    </>
  )
}

export function ShowAs({ id, text, by, msg }: { id: string; text: string; by?: string; msg?: string }) {
  return (
    <Menu
      side="left"
      align="end"
      width={252}
      trigger={
        <IconButton label="Show this as…" side="left" className="size-6 rounded-[7px] text-ink-3 data-[state=open]:bg-hover data-[state=open]:text-ink">
          <Shapes className="size-3.5" />
        </IconButton>
      }
    >
      <IuiContext.Provider value={{ replyTo: by, msg }}>
        <Forms id={id} text={text} by={by} />
      </IuiContext.Provider>
    </Menu>
  )
}
