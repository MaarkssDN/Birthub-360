import type { NodeProps } from '@xyflow/react';
import type { StudioNode } from '../../../lib/studio/types.js';
import { UnifiedNode } from './UnifiedNode.js';

export function StartNode(props: NodeProps<StudioNode>) {
  return (
    <UnifiedNode
      {...props}
      iconName="Play"
      colorClass="bg-ok-solid text-ok-active"
      headerTitle="Start"
      inputs={0}
      outputs={1}
    />
  );
}

export function EndNode(props: NodeProps<StudioNode>) {
  return (
    <UnifiedNode
      {...props}
      iconName="Square"
      colorClass="bg-critical text-critical-active"
      headerTitle="End"
      inputs={1}
      outputs={0}
    />
  );
}

export function PromptNode(props: NodeProps<StudioNode>) {
  return (
    <UnifiedNode
      {...props}
      iconName="MessageSquare"
      colorClass="bg-iris text-iris"
      headerTitle="Prompt"
    />
  );
}

export function ConditionNode(props: NodeProps<StudioNode>) {
  return (
    <UnifiedNode
      {...props}
      iconName="GitBranch"
      colorClass="bg-warning-solid text-warning-active"
      headerTitle="Condition"
      outputs={2}
    />
  );
}

export function ToolNode(props: NodeProps<StudioNode>) {
  return (
    <UnifiedNode
      {...props}
      iconName="Wrench"
      colorClass="bg-brand text-brand-ink dark:text-brand"
      headerTitle="Tool"
    />
  );
}

export function LlmNode(props: NodeProps<StudioNode>) {
  return (
    <UnifiedNode
      {...props}
      iconName="BrainCircuit"
      colorClass="bg-iris text-iris-active"
      headerTitle="LLM Provider"
    />
  );
}

export function VoiceNode(props: NodeProps<StudioNode>) {
  return (
    <UnifiedNode
      {...props}
      iconName="Mic"
      colorClass="bg-brand-2 text-brand-2-active"
      headerTitle="Voice Configuration"
    />
  );
}

export function QuestionNode(props: NodeProps<StudioNode>) {
  return (
    <UnifiedNode
      {...props}
      iconName="HelpCircle"
      colorClass="bg-ok-solid text-ok-active"
      headerTitle="Question"
      outputs={2}
    />
  );
}

export function SwitchNode(props: NodeProps<StudioNode>) {
  return (
    <UnifiedNode
      {...props}
      iconName="Split"
      colorClass="bg-warning-solid text-warning-active"
      headerTitle="Switch"
      outputs={3}
    />
  );
}

export function MemoryNode(props: NodeProps<StudioNode>) {
  return (
    <UnifiedNode
      {...props}
      iconName="Database"
      colorClass="bg-ok-solid text-ok-active"
      headerTitle="Memory"
    />
  );
}

export function KnowledgeNode(props: NodeProps<StudioNode>) {
  return (
    <UnifiedNode
      {...props}
      iconName="BookOpen"
      colorClass="bg-brand text-brand-active"
      headerTitle="Knowledge Base"
    />
  );
}

export function HumanHandoffNode(props: NodeProps<StudioNode>) {
  return (
    <UnifiedNode
      {...props}
      iconName="Headphones"
      colorClass="bg-critical text-critical-active"
      headerTitle="Human Handoff"
      outputs={0}
    />
  );
}
