// Fenster-Ereignis, das den Feedback-Dialog öffnet. Eigene, winzige Datei: die Hülle (Sidebar, Icon-Rail, Tab-Leiste) lädt nur
// sie ins Start-Bündel – Dialog, Screenshot und Wortlaute kommen erst mit dem nachgeladenen Feedback-Teil (E22, 23.10.2026).
export const FEEDBACK_EVENT = 'crm:feedback'

/** „Feedback geben“: FeedbackKnopf (in der AppShell nachgeladen) nimmt erst den Screenshot auf und öffnet dann den Dialog. */
export function feedbackOeffnen(): void {
  window.dispatchEvent(new Event(FEEDBACK_EVENT))
}
