import { useI18n } from '../../i18n/store';
import { openFeedback } from './feedback-store';

/** Atalho para o formulário de contato nas telas de erro (tipo "Erro" já marcado). */
export function ReportProblemButton() {
  const { m } = useI18n();
  return (
    <button type="button" className="button button--ghost" onClick={() => openFeedback('bug')}>
      {m.feedback.reportProblem}
    </button>
  );
}
