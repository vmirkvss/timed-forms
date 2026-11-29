import { useId } from 'react';
import { OTHER_ID, type AnswerValue, type Block, type ChoiceBlock, type TextAnswerBlock } from '../lib/types';
import type { Strings } from './i18n';

export function Paragraphs({ text, className }: { text: string; className?: string }) {
  const paras = text.split(/\n{1,}/).map((p) => p.trim()).filter(Boolean);
  return (
    <div className={className}>
      {paras.map((p, i) => (
        <p key={i}>{p}</p>
      ))}
    </div>
  );
}

interface Props {
  block: Block;
  value: AnswerValue | undefined;
  error: string | undefined;
  onChange: (v: AnswerValue) => void;
  t: Strings;
}

export function BlockView({ block, value, error, onChange, t }: Props) {
  switch (block.type) {
    case 'heading':
      return <h2 className="run-heading">{block.text}</h2>;
    case 'text':
      return <Paragraphs text={block.text} className="reading" />;
    case 'single':
    case 'multi':
      return <ChoiceQuestion block={block} value={value} error={error} onChange={onChange} t={t} />;
    case 'short':
    case 'long':
      return <TextQuestion block={block} value={value} error={error} onChange={onChange} t={t} />;
  }
}

function QuestionTitle({ id, title, required, t }: { id: string; title: string; required: boolean; t: Strings }) {
  return (
    <div className="q-title" id={id}>
      {title}
      {required ? (
        <span className="q-req" aria-hidden="true">
          {' '}
          *
        </span>
      ) : (
        <span className="q-opt"> ({t.optional})</span>
      )}
    </div>
  );
}

function ChoiceQuestion({ block, value, error, onChange, t }: Omit<Props, 'block'> & { block: ChoiceBlock }) {
  const uid = useId();
  const chosen = value?.choice ?? [];
  const multi = block.type === 'multi';

  const toggle = (id: string) => {
    if (multi) {
      const next = chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id];
      onChange({ ...value, choice: next });
    } else {
      onChange({ ...value, choice: [id] });
    }
  };

  const options = block.options.map((o) => ({ id: o.id, label: o.label }));
  const otherChosen = chosen.includes(OTHER_ID);

  return (
    <fieldset
      className={'question' + (error ? ' has-error' : '')}
      aria-labelledby={`${uid}-t`}
      aria-describedby={error ? `${uid}-e` : undefined}
      data-block={block.id}
    >
      <QuestionTitle id={`${uid}-t`} title={block.title} required={block.required} t={t} />
      <div className="choices">
        {options.map((o) => (
          <label key={o.id} className={'choice' + (chosen.includes(o.id) ? ' is-checked' : '')}>
            <input
              type={multi ? 'checkbox' : 'radio'}
              name={uid}
              checked={chosen.includes(o.id)}
              onChange={() => toggle(o.id)}
            />
            <span>{o.label}</span>
          </label>
        ))}
        {block.other && (
          <div className={'choice choice-other' + (otherChosen ? ' is-checked' : '')}>
            <label className="choice-other-label">
              <input
                type={multi ? 'checkbox' : 'radio'}
                name={uid}
                checked={otherChosen}
                onChange={() => toggle(OTHER_ID)}
              />
              <span>{block.otherLabel ?? t.other}</span>
            </label>
            <input
              className="input other-input"
              type="text"
              aria-label={block.otherLabel ?? t.other}
              placeholder={t.yourAnswer}
              value={value?.other ?? ''}
              maxLength={500}
              onChange={(e) => {
                const text = e.target.value;
                let choice = chosen;
                if (text && !otherChosen) choice = multi ? [...chosen, OTHER_ID] : [OTHER_ID];
                onChange({ ...value, choice, other: text });
              }}
            />
          </div>
        )}
      </div>
      {error && (
        <p className="field-error" id={`${uid}-e`} role="alert">
          {error}
        </p>
      )}
    </fieldset>
  );
}

function TextQuestion({ block, value, error, onChange, t }: Omit<Props, 'block'> & { block: TextAnswerBlock }) {
  const uid = useId();
  return (
    <div className={'question' + (error ? ' has-error' : '')} data-block={block.id}>
      <label htmlFor={`${uid}-i`}>
        <QuestionTitle id={`${uid}-t`} title={block.title} required={block.required} t={t} />
      </label>
      {block.type === 'short' ? (
        <input
          id={`${uid}-i`}
          className="input"
          type="text"
          maxLength={500}
          placeholder={t.yourAnswer}
          value={value?.text ?? ''}
          aria-invalid={!!error}
          onChange={(e) => onChange({ text: e.target.value })}
        />
      ) : (
        <textarea
          id={`${uid}-i`}
          className="input textarea"
          rows={3}
          maxLength={5000}
          placeholder={t.yourAnswer}
          value={value?.text ?? ''}
          aria-invalid={!!error}
          onChange={(e) => onChange({ text: e.target.value })}
        />
      )}
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
