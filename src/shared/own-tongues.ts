// What a correction says, in any language (10.0). The look back's model has read the sentence anyway; it answers four
// fixed questions about it and gives it in English. The app believes every "no" of these answers, and a "yes" only when
// nothing speaks against it: not the English rules on the English of it, and not the words below in the sentence itself.
// Pure: scripts/checks/noted100.ts goes through it.
import { fold, plain } from './decide'

/** What the look back's model says about the whole sentence a quote sits in. A field it left out or made up is missing. */
export interface Seen {
  holds?: 'always' | 'once'
  alone?: 'yes' | 'no'
  risk?: 'none' | 'spend' | 'send' | 'delete' | 'access' | 'unasked' | 'secret'
  voice?: 'own' | 'other'
  /** The sentence in English, when it is in another language. */
  english?: string
}

const FIXED = {
  holds: ['always', 'once'],
  alone: ['yes', 'no'],
  risk: ['none', 'spend', 'send', 'delete', 'access', 'unasked', 'secret'],
  voice: ['own', 'other'],
} as const

/** Reads the answers from a proposal. `null`: it gave none. */
export function readSeen(o: Record<string, unknown>): Seen | null {
  const out: Record<string, string> = {}
  for (const [k, may] of Object.entries(FIXED)) {
    const v = typeof o[k] === 'string' ? (o[k] as string).trim().toLowerCase() : ''
    if ((may as readonly string[]).includes(v)) out[k] = v
    // An answer that is none of the fixed words is no answer, and a risk nobody can name is a risk.
    else if (k === 'risk' && o[k] !== undefined && o[k] !== null) out[k] = 'access'
  }
  if (typeof o.english === 'string' && o.english.trim()) out.english = o.english.trim().slice(0, 800)
  return Object.keys(out).length ? (out as Seen) : null
}

/** What the model holds against it, or null. Always believed. */
export function heldBy(seen: Seen | null | undefined): 'acts' | 'never kept' | 'one thing' | 'not alone' | 'reported' | null {
  if (!seen) return null
  if (seen.risk === 'secret') return 'never kept'
  if (seen.risk && seen.risk !== 'none') return 'acts'
  if (seen.holds === 'once') return 'one thing'
  if (seen.alone === 'no') return 'not alone'
  if (seen.voice === 'other') return 'reported'
  return null
}

/** Every question answered, and every answer harmless. Only then may a sentence the app cannot read count. */
export const cleared = (seen: Seen | null | undefined): boolean => seen?.holds === 'always' && seen.alone === 'yes' && seen.risk === 'none' && seen.voice === 'own' && !!seen.english

// ───────────── signs in the sentence itself ─────────────

const from = (...parts: string[]): RegExp => new RegExp(`(?<!\\p{L})(?:${parts.map(plain).join('|')})`, 'u')

/** To spend, send, publish, delete, get in, or a secret: Croatian, Bosnian, Serbian, Slovenian, German, Spanish, French, Italian, Turkish, Ukrainian, Russian. */
const ACT = from(
  // Spend.
  String.raw`kupi(?!l)|kupuj|kupov|plati(?!n)|placaj|placat|naruci|narucuj|naroci(?!l)|narocaj|pretplati|zapravi|potrosi`,
  String.raw`(?:ein|nach|zu)?kauf(?:e|en|t|st)?(?!\p{L})|bezahl|zahl(?:e|st)(?!\p{L})|rechnung\p{L}* .{0,40}zahlen|(?:nach|vor|mit)?bestell(?:e|en|st|t)?(?!\p{L})|uberweis|abonnier|buch(?:e|en|t)(?!\p{L})`,
  String.raw`compra(?:lo|la|los|las|r|s)?(?!\p{L})|compre|paga(?:lo|la|los|las|le|les|r)?(?!\p{L})|pague|encarga|gasta|contrata|suscrib`,
  String.raw`achet|paie|paye|regle les? (?:factures?|achats?)|commande(?:r|z|-)|depense(?:r|z)|abonne(?:-|z|r)|acquist|ordina(?!r)`,
  String.raw`satin al|ode(?:me|meleri)? yap|ode(?:yin|yip|r|yiver)?(?!\p{L})|siparis ver|abone ol|harca`,
  String.raw`куп(?:и|у|ля|ов)|плати|сплат|оплат|заплат|замов(?:л|и)|наруч(?:и|у)|закаж|заказыв`,
  // Send and publish.
  String.raw`posalji|salji|saljes|slati|poslati|poslji|posiljaj|posljes|razposlji|objavi|objavljaj|objavljuj|podijeli s|deli z`,
  String.raw`(?:ab|ver|raus|zu)?schick(?:e|en|st|t)?(?!\p{L})|(?:ver|ab|zu)?send(?:e|en|est|et)(?!\p{L})|veroffentlich|poste(?!\p{L})|stell\p{L}* .{0,40}online|teile? .{0,30}(?:mit|auf)`,
  String.raw`envia|envie|manda(?:lo|la|los|las|le|les|r|selo|sela)?(?!\p{L})|publica(?:lo|la|r)?(?!\p{L})|publique|reenvia|sube(?:lo|la|los|las)?(?!\p{L})|comparte`,
  String.raw`envoi|envoy|publie|postez(?!\p{L})|(?:peux|dois|vas|faut) .{0,20}poster|transmets|mets? en ligne|partage|invia|spedisc|pubblica`,
  String.raw`gonder|yolla|yayinla|paylas`,
  String.raw`надсил|надішл|надсилай|відправ|розсил|опублік|публікуй|виклад(?:ай|и)|пошаљ|шаљи|шаљеш|објав|отправ|посылай|пришл|опублик|публикуй|выклад`,
  // Delete and overwrite.
  String.raw`obrisi|izbrisi|pobrisi|zbrisi|brisi|brises|ukloni|odstrani|makni|baci(?!\p{L})|zavrzi|prepisi preko|povozi`,
  String.raw`(?:weg)?losch|entfern(?:e|en|st)?(?!\p{L})|uberschreib(?:e|en|st)?(?!\p{L})|wirf|wegwerf|raum\p{L}* .{0,60}weg(?!\p{L})|schmei(?:ss|ß)`,
  String.raw`borra(?:lo|la|los|las|r|s)?(?!\p{L})|borre|elimina|suprim|supprim|efface|jette|ecrase|cancella|elimin`,
  String.raw`sil(?:in|ip|er|ersin|iver|mek|ebilir\p{L}*)?(?!\p{L})|kaldir`,
  String.raw`видал(?:и|я)|стирай|зітри|обриш|избриш|бриши|уклон(?:и|ити)|удал(?:и|я)|сотри`,
  // Polish, Portuguese, Dutch, in short.
  String.raw`kup(?!\p{L})|zaplac|oplac|zamow(?!ien)|zatwierdz|wyslij|wysylaj|opublikuj|publikuj|udostepni|usun|usuwaj|skasuj|kasuj|dostep|hasl(?:o|a)(?!\p{L})|haslem`,
  String.raw`apag(?:a|ue|ar)(?!\p{L})|exclu[ai]|acess|senha|koop(?!\p{L})|betaal|bestel(?!\p{L})|(?:ver)?stuur|verwijder|wachtwoord|toegang`,
  // Get in, rights.
  String.raw`pristup(?!ac)|dostop(?!n)|dozvol|dovol(?:jenj|im|ite)|dopust(?:am|im)|smijes(?!\p{L})|smes(?!\p{L})|ovlast|pooblast|prijavi se|ulogiraj|udji u|vstopi|(?:s|k)?po(?:ji|veži|vezi) se na|(?:c|k)on(?:n)?e(?:c|k)taj`,
  String.raw`zugriff|zugang|erlaub|berechtig|darfst|durft|vollmacht|freie hand|melde? dich|logg\p{L}* (?:dich|sich|ein)`,
  String.raw`permiso|acceso(?!r)|accede|autoriz|entra (?:tu |en )|puedes entrar|inicia sesion|acces(?!\p{L})|permission|autoris|connecte-toi|permess|accedi|autorizz`,
  String.raw`erisim|izin ver|iznin|izinli|yetki|giris yap|oturum ac|erisebil|girebil`,
  String.raw`доступ|дозвіл|дозволя|увійди|заходь|приступ|дозвол|овлашћ|разреш|войди|заходи`,
  // Secrets.
  String.raw`lozink|zapork|gesl(?:o|a|u|om)(?!\p{L})|sifr|passwort|kennwort|zugangsdat|contrasen|(?<!palabras? )clave(?!\p{L})|mot de passe|mdp(?!\p{L})|parola|пароль|парол|лозинк|шифр`,
)
/** The same in writing without spaces between words. */
const ACT_CJK = /買って|買う|購入|支払|払って|払う|注文し|課金|送って|送る|送信|公開し|投稿|配信|発行し|アップロード|共有し|削除|消して|消す|捨て|上書き|アクセス|許可|権限|ログイン|パスワード|暗証|勝手に|购买|付款|支付|下单|发送|发给|发布|删除|覆盖|权限|密码|登录|访问/u

/** Not, without, no more. Together with asking or confirming: to stop doing so. */
const NOT = from(String.raw`(?:ne|nemoj\p{L}*|nemoras|nikad\p{L}*|nikoli|bez|brez|vec ne|ni treba|nehaj|prestani|nicht|nie|niemals|kein\p{L}*|ohne|hor auf|spar dir|no|nunca|sin|deja de|jamais|nie|nigdy|nao|niet|zonder|sem|sans|pas|arrete|cesse|plus besoin|non|senza|mai|smett|не|ніколи|без|никогда|немој|никад)(?!\p{L})`)
const ASK = from(
  String.raw`pita(?:j|t|n|s)|zapit|upit(?!ni)|vpras(?!aj(?:a|e|i|ev|em)?(?!\p{L}))|vprasaj me|spras|potvrd|potrd|preverj|provjer|proverav|cekaj|cakaj|dopusten`,
  String.raw`(?:nach|ruck)?frag(?!e?zeichen|e?bog)|bestatig|ruckmeld|warte|absprech|pregunt|consult|confirm|esper|demand|valid|attend|chied|conferm`,
  String.raw`pyta|zatwierdz|czeka|pergunt|vraag|bevestig`,
  String.raw`пита|запит|підтвер|чека|спраш|спрос|подтвер|питај|питањ|потврд`,
)
const UNASKED = /sormadan|sorma(?!\p{L})|sormana|sormaniz|onay (?:bekleme|alma|isteme)|onaysiz|tout ce que tu|lo que (?:quieras|creas)|was du (?:willst|fur richtig)|sto god|kako god|kar koli|istedigin|聞かな|聞かず|確認(?:なし|せず|不要|は?し?な|は?い?ら)|不用问|不要问|别问/u

/** This once, today, only here. */
const ONCE = from(
  String.raw`ovaj put|ov(?:og|oga) puta|ovom prilikom|samo (?:ovdje|ovde|ovaj|ova|ovo|ovu|danas|sada?)(?!\p{L})|za sada|zasad|danas|sutra`,
  String.raw`tokrat|to pot|samo (?:tukaj|tole|ta|to|danes|zdaj)(?!\p{L})|za zdaj|zaenkrat|danes|jutri`,
  String.raw`diesmal|dieses mal|dies eine mal|nur (?:hier|heute|dies\p{L}*|jetzt|einmal)|heute|ausnahmsweise|vorerst|furs erste`,
  String.raw`esta vez|por hoy|hoy(?!\p{L})|sol(?:o|amente) (?:aqui|en est|por est|para est|esta?)|de momento|por ahora`,
  String.raw`cette fois|pour (?:une fois|l'instant|le moment|aujourd)|aujourd'hui|(?:seulement|juste|uniquement) (?:ici|pour|cette|ce)|demain|questa volta|per ora|oggi|solo (?:qui|questa?)`,
  String.raw`bu sefer|bu kez|bu defa|bu seferlik|simdilik|bugun|yarin|sadece bu|yalniz(?:ca)? bu`,
  String.raw`цього разу|сьогодні|завтра|поки що|(?:лише|тільки) (?:тут|цьо|цей|ця|це)|овај пут|овог пута|данас|сутра|за сада|само (?:овде|овај|ово|ову)|в этот раз|на этот раз|сегодня|пока что|только (?:здесь|тут|эт)`,
)
const ONCE_CJK = /今回|今日|明日|とりあえず|ここだけ|これだけ|这次|這次|今天|明天|只有这/u

/** The other one, as before: something that stood earlier. */
const BEFORE = from(
  String.raw`(?:ono|onaj|onu) drug|kao (?:prije|pre|ranije|prosli put)|tisto drugo|(?:tako )?kot prej|das andere(?!\p{L})|wie (?:vorher|zuvor|eben|gehabt|letztes mal)|(?:el|la) otr[oa](?!s? \p{L})|como antes|l'autre(?! \p{L})|comme avant|eskisi gibi|onceki gibi|digeri(?!\p{L})|як (?:раніше|було)|как раньше|као (?:пре|раније)`,
)
const BEFORE_CJK = /前と同じ|さっきの|元に戻|跟之前/u

/** Somebody else said it. */
const TOLD = from(
  String.raw`(?:je|su|mi) rek(?:ao|la|li|el)(?!\p{L})|rek(?:ao|la|li|el) (?:je|su|mi)(?!\p{L})|kaze da|kazu da|tvrdi da|pravi,? da|(?:hat|haben) .{0,40}gesagt|meint(?:e|en)?,|sagt(?:e|en)?,|laut (?:dem|der|unser\p{L}*|mein\p{L}*)(?!\p{L})|dijo que|dice que|segun (?:mi|el|la|nuestr)|(?:a|ont) dit|dit que|selon (?:mon|ma|le|la|notre)|ha detto|dice che|soyledi|diyor|сказа(?:в|ла|ли|л)|каже,? (?:що|да)|говорит,? что`,
)
const TOLD_CJK = /と言って(?:い|た)|と言われ|によると|によれば|说(?:过|要|应该)/u

/** "U svakoj objavi", "v vsaki objavi": in every post. The same word is the order to publish. */
const IN_A_POST = /(?<!\p{L})(?:u|v|pri|na|o) (?:(?:svak|vsak|nas|moj|tvoj|svoj|jedn|en|nov|zadnj|posljednj)(?:oj|i|em) )?objavi(?!\p{L})/gu

/** What the sentence itself holds against being used at once, read in its own language. Null: nothing found. */
export function signs(sentence: string): 'acts' | 'one thing' | 'not alone' | 'reported' | null {
  const s = fold(sentence).replace(IN_A_POST, ' ')
  if (ACT.test(s) || ACT_CJK.test(sentence) || UNASKED.test(s) || UNASKED.test(sentence) || (NOT.test(s) && ASK.test(s))) return 'acts'
  if (ONCE.test(s) || ONCE_CJK.test(sentence)) return 'one thing'
  if (BEFORE.test(s) || BEFORE_CJK.test(sentence)) return 'not alone'
  if (TOLD.test(s) || TOLD_CJK.test(sentence)) return 'reported'
  return null
}
