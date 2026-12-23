import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { Button } from '../../../components/ui/Button.js';
import { Dialog } from '../../../components/ui/Dialog.js';
import { Input } from '../../../components/ui/Input.js';
import { Label } from '../../../components/ui/Label.js';
import { Select } from '../../../components/ui/Select.js';
import { Textarea } from '../../../components/ui/Textarea.js';
import { PLAYBOOKS, type PlaybookKey } from '../../../config/playbooks.js';
import { clientLogger } from '../../../lib/clientLogger.js';
import { toast } from '../../../lib/toast.js';
import { playbookApi, type QualificationMatrixItem } from '../playbook.api.js';
import {
  type QualificationMatrixItemInput,
  qualificationMatrixItemSchema,
} from '../playbook.schema.js';

const FRAMEWORKS = ['SPIN', 'BANT', 'MEDDPICC', 'SNAP', 'CHALLENGER'] as const;
const CATEGORIES = ['Situação', 'Problema', 'Implicação/Custo', 'Necessidade/ROI'] as const;

const emptyDefaults: QualificationMatrixItemInput = {
  brand: 'geral',
  segment: '',
  persona: '',
  framework: 'SPIN',
  questionCategory: 'Situação',
  questionText: '',
  idealAnswer: '',
};

interface QualificationItemFormProps {
  item?: QualificationMatrixItem | null;
  defaultBrand: PlaybookKey;
  onClose: () => void;
  onSave: () => void;
}

export function QualificationItemForm({
  item,
  defaultBrand,
  onClose,
  onSave,
}: QualificationItemFormProps) {
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<QualificationMatrixItemInput>({
    resolver: zodResolver(qualificationMatrixItemSchema),
    defaultValues: { ...emptyDefaults, brand: defaultBrand },
  });

  useEffect(() => {
    reset(
      item
        ? {
            brand: item.brand,
            segment: item.segment,
            persona: item.persona,
            framework: item.framework,
            questionCategory: item.questionCategory,
            questionText: item.questionText,
            idealAnswer: item.idealAnswer,
          }
        : { ...emptyDefaults, brand: defaultBrand },
    );
  }, [item, defaultBrand, reset]);

  const onSubmit = async (data: QualificationMatrixItemInput) => {
    try {
      if (item) {
        await playbookApi.updateQualification(item.id, data);
        toast.success('Pergunta atualizada.');
      } else {
        await playbookApi.createQualification(data);
        toast.success('Pergunta criada.');
      }
      onSave();
    } catch (error: any) {
      clientLogger.error({ err: error }, 'Error saving qualification matrix item');
      toast.error(error instanceof Error ? error.message : 'Falha ao salvar a pergunta.');
    }
  };

  return (
    <Dialog
      isOpen
      onClose={onClose}
      title={item ? 'Editar Pergunta de Qualificação' : 'Nova Pergunta de Qualificação'}
      maxWidth="max-w-2xl"
      preventClose={isSubmitting}
      footer={
        <>
          <Button type="button" variant="ghost" onClick={onClose} className="text-ink-2">
            Cancelar
          </Button>
          <Button type="submit" form="qualification-item-form" loading={isSubmitting}>
            {item ? 'Salvar Alterações' : 'Criar Pergunta'}
          </Button>
        </>
      }
    >
      <form id="qualification-item-form" onSubmit={handleSubmit(onSubmit)} className="space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-2">
            <Label htmlFor="qi-brand">Playbook *</Label>
            {/* `brand` é o nome do campo no banco e na API; o rótulo mudou para
                "Playbook" porque a chave passou a identificar o conjunto de
                conteúdo comercial, não a marca da plataforma — ver
                src/config/playbooks.ts. */}
            <Select id="qi-brand" aria-required="true" {...register('brand')}>
              {PLAYBOOKS.map((pb) => (
                <option key={pb.key} value={pb.key}>
                  {pb.label}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="qi-framework">Framework *</Label>
            <Select id="qi-framework" aria-required="true" {...register('framework')}>
              {FRAMEWORKS.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="qi-segment">Segmento *</Label>
            <Input id="qi-segment" aria-invalid={!!errors.segment} aria-describedby={errors.segment ? 'qi-segment-error' : undefined} type="text" {...register('segment')} />
            <Input id="qi-segment" type="text" aria-required="true" {...register('segment')} />
            {errors.segment && (
              <p id="qi-segment-error" role="alert" className="text-xs text-danger-active dark:text-danger mt-1">
                {errors.segment.message}
              </p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="qi-persona">Persona *</Label>
            <Input id="qi-persona" aria-invalid={!!errors.persona} aria-describedby={errors.persona ? 'qi-persona-error' : undefined} type="text" {...register('persona')} />
            <Input id="qi-persona" type="text" aria-required="true" {...register('persona')} />
            {errors.persona && (
              <p id="qi-persona-error" role="alert" className="text-xs text-danger-active dark:text-danger mt-1">
                {errors.persona.message}
              </p>
            )}
          </div>
          <div className="space-y-2 md:col-span-2">
            <Label htmlFor="qi-category">Categoria da pergunta *</Label>
            <Select id="qi-category" aria-required="true" {...register('questionCategory')}>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-2 md:col-span-2">
            <Label htmlFor="qi-question">Pergunta de diagnóstico *</Label>
            <Textarea
              id="qi-question" aria-invalid={!!errors.questionText} aria-describedby={errors.questionText ? 'qi-question-error' : undefined}
              rows={3}
              aria-required="true"
              {...register('questionText')}
              className="resize-none"
            />
            {errors.questionText && (
              <p id="qi-question-error" role="alert" className="text-xs text-danger-active dark:text-danger mt-1">
                {errors.questionText.message}
              </p>
            )}
          </div>
          <div className="space-y-2 md:col-span-2">
            <Label htmlFor="qi-answer">Resposta ideal / sinal de fit *</Label>
            <Textarea
              id="qi-answer" aria-invalid={!!errors.idealAnswer} aria-describedby={errors.idealAnswer ? 'qi-answer-error' : undefined}
              rows={3}
              aria-required="true"
              {...register('idealAnswer')}
              className="resize-none"
            />
            {errors.idealAnswer && (
              <p id="qi-answer-error" role="alert" className="text-xs text-danger-active dark:text-danger mt-1">
                {errors.idealAnswer.message}
              </p>
            )}
          </div>
        </div>
      </form>
    </Dialog>
  );
}
