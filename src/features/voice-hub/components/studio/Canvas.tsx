import {
  applyEdgeChanges,
  applyNodeChanges,
  Background,
  BackgroundVariant,
  type Connection,
  Controls,
  type EdgeChange,
  MiniMap,
  type NodeChange,
  ReactFlow,
  ReactFlowProvider,
  SelectionMode,
  useOnSelectionChange,
  useReactFlow,
} from '@xyflow/react';
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import '@xyflow/react/dist/style.css';

import { authClient } from '../../../../lib/auth-client.js';
import { validationEngine } from '../../../../lib/studio/ValidationEngine.js';
import type { StudioEdge, StudioNode } from '../../lib/studio/types.js';
import { useStudioStore, workflowGraphSnapshot } from '../../store/useStudioStore.js';
import { useWorkflowPersistence } from '../../store/useWorkflowPersistence.js';
import { StudioEdge as CustomStudioEdge } from './edges/StudioEdge.js';
import {
  ConditionNode,
  EndNode,
  HumanHandoffNode,
  KnowledgeNode,
  LlmNode,
  MemoryNode,
  PromptNode,
  QuestionNode,
  StartNode,
  SwitchNode,
  ToolNode,
  VoiceNode,
} from './nodes/index.js';
import { BottomDrawer } from './panels/BottomDrawer.js';
import { InspectorPanel } from './panels/InspectorPanel.js';
import { LayersPanel } from './panels/LayersPanel.js';
import { TopBar } from './panels/TopBar.js';
import { VersionHistoryPanel } from './panels/VersionHistoryPanel.js';

const TestSimulatorModal = lazy(() =>
  import('./panels/TestSimulatorModal.js').then((m) => ({ default: m.TestSimulatorModal })),
);

const nodeTypes = {
  start: StartNode,
  end: EndNode,
  prompt: PromptNode,
  condition: ConditionNode,
  tool: ToolNode,
  llm: LlmNode,
  voice: VoiceNode,
  question: QuestionNode,
  switch: SwitchNode,
  memory: MemoryNode,
  knowledge: KnowledgeNode,
  human_handoff: HumanHandoffNode,
};

const edgeTypes = {
  studioEdge: CustomStudioEdge,
};

function CanvasInner({ contextKey }: { contextKey: string | null }) {
  const { loadState, saveState, retryLoad, retrySave } = useWorkflowPersistence(contextKey);
  const [isSimulatorOpen, setIsSimulatorOpen] = useState(false);

  const {
    nodes,
    edges,
    selectedNodeId,
    setSelectedNodeId,
    setNodes,
    setEdges,
    connectNodes,
    nodeLifecycles,
    publishWorkflowToServer,
    publishState,
    publishIssues,
    openVersionHistory,
  } = useStudioStore();

  useEffect(() => {
    // Auto-dismiss the publish result banner; the outcome is still visible afterwards via the
    // Errors & Validation tab (BottomDrawer) and the persistent simulation log, so nothing is
    // silently lost — this just keeps a stale "published" toast from sitting on screen forever.
    if (publishState === 'success' || publishState === 'error') {
      const timer = setTimeout(() => useStudioStore.setState({ publishState: 'idle' }), 5000);
      return () => clearTimeout(timer);
    }
  }, [publishState]);

  const { zoomIn, zoomOut, fitView } = useReactFlow();

  useOnSelectionChange({
    onChange: ({ nodes: selectedNodes }) => {
      setSelectedNodeId(selectedNodes.length > 0 ? selectedNodes[0].id : null);
    },
  });

  const selectedNode = nodes.find((n) => n.id === selectedNodeId) || null;

  const result = validationEngine.validate(nodes, edges);
  const issues = result.issues;

  const renderedNodes = nodes.map((n) => {
    const nodeIssues = issues.filter((i) => !i.nodeId || i.nodeId === n.id);
    const lifecycle = nodeLifecycles[n.id] || 'Ready';
    return {
      ...n,
      data: {
        ...n.data,
        lifecycleState: lifecycle,
        validation: {
          isValid: nodeIssues.filter((i) => i.type === 'error').length === 0,
          errors: nodeIssues.filter((i) => i.type === 'error').map((i) => i.message),
          warnings: nodeIssues.filter((i) => i.type === 'warning').map((i) => i.message),
        },
      },
    };
  });

  const onNodesChange = useCallback(
    (changes: NodeChange<StudioNode>[]) => setNodes((nds) => applyNodeChanges(changes, nds)),
    [setNodes],
  );

  const onEdgesChange = useCallback(
    (changes: EdgeChange<StudioEdge>[]) => setEdges((eds) => applyEdgeChanges(changes, eds)),
    [setEdges],
  );

  const onConnect = useCallback((params: Connection) => connectNodes(params), [connectNodes]);

  // Do not mount editor controls during hydration: mouse, tab focus, and ReactFlow keyboard
  // deletion cannot modify the demonstration or a previous session's graph.
  if (loadState !== 'ready' || !contextKey) {
    return (
      <div className="flex flex-1 items-center justify-center bg-[#0B0D14] p-6 text-slate-300">
        {loadState === 'error' ? (
          <div role="alert" className="space-y-4 text-center">
            <p>Não foi possível carregar o fluxo. O backend pode estar indisponível.</p>
            <p>Edição e salvamento automático bloqueados para proteger os dados existentes.</p>
            <button type="button" onClick={retryLoad}>
              Tentar novamente
            </button>
          </div>
        ) : (
          <p role="status">
            {contextKey
              ? 'Carregando o fluxo salvo da organização...'
              : 'Aguardando sessão e organização autenticadas...'}
          </p>
        )}
      </div>
    );
  }

  const graphIsSaved = workflowGraphSnapshot(nodes, edges) === useStudioStore.getState().savedGraph;
  return (
    <div className="flex flex-col flex-1 min-h-0 bg-[#0B0D14]">
      <div
        role={saveState === 'error' ? 'alert' : 'status'}
        className="px-4 py-2 text-xs text-slate-300"
      >
        {saveState === 'error'
          ? 'Falha ao salvar. Alterações não confirmadas.'
          : saveState === 'saving'
            ? 'Salvando versão enviada...'
            : graphIsSaved
              ? 'Fluxo carregado ou gravação confirmada pelo servidor.'
              : 'Alterações locais aguardando salvamento.'}
        {saveState === 'error' && (
          <button type="button" onClick={retrySave} className="ml-4">
            Tentar salvar novamente
          </button>
        )}
      </div>
      <TopBar
        issues={issues}
        onZoomIn={() => zoomIn({ duration: 300 })}
        onZoomOut={() => zoomOut({ duration: 300 })}
        onFitView={() => fitView({ duration: 500, padding: 0.2 })}
        onSimulate={() => setIsSimulatorOpen(true)}
        onPublish={() => publishWorkflowToServer()}
        onOpenVersionHistory={openVersionHistory}
        publishState={publishState}
        publishIssues={publishIssues}
      />

      {isSimulatorOpen && (
        <Suspense
          fallback={
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B0D14]/80">
              <div className="flex items-center gap-3 text-sm text-gray-300">
                <div className="h-5 w-5 animate-spin rounded-full border-2 border-gray-600 border-t-white" />
                Loading simulator...
              </div>
            </div>
          }
        >
          <TestSimulatorModal onClose={() => setIsSimulatorOpen(false)} />
        </Suspense>
      )}

      <div className="flex-1 flex min-h-0 relative">
        <LayersPanel nodes={nodes} />

        <div className="flex-1 relative bg-[#0B0D14] overflow-hidden">
          <ReactFlow
            nodes={renderedNodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            fitView
            minZoom={0.1}
            maxZoom={2}
            snapToGrid={true}
            snapGrid={[20, 20]}
            elevateNodesOnSelect={true}
            selectionMode={SelectionMode.Partial}
            panOnScroll={true}
            zoomOnPinch={true}
            panOnDrag={[1, 2]} // Space + drag also works by default
            selectionOnDrag={true}
            nodesFocusable={true}
            edgesFocusable={true}
            ariaLabelConfig={{
              'node.a11yDescription.default':
                'Pressione Enter ou Espaço para selecionar o nó. Use as setas para mover o nó selecionado e Delete para removê-lo.',
              'edge.a11yDescription.default':
                'Pressione Enter ou Espaço para selecionar a conexão e Delete para removê-la.',
              'controls.ariaLabel': 'Controles do editor de fluxo',
              'controls.zoomIn.ariaLabel': 'Aumentar zoom',
              'controls.zoomOut.ariaLabel': 'Diminuir zoom',
              'controls.fitView.ariaLabel': 'Ajustar fluxo à tela',
              'controls.interactive.ariaLabel': 'Alternar interatividade do editor',
              'minimap.ariaLabel': 'Minimapa do fluxo',
              'handle.ariaLabel': 'Ponto de conexão',
            }}
          >
            <Background
              variant={BackgroundVariant.Dots}
              gap={24}
              size={1}
              color="rgba(255, 255, 255, 0.08)"
            />
            <Controls className="!bg-[#1A1D2D]/80 !border-white/10 !shadow-lg rounded-lg overflow-hidden backdrop-blur-xl [&_button]:!bg-transparent [&_button]:!border-white/5 [&_button]:!text-gray-300 hover:[&_button]:!bg-white/10" />
            <MiniMap
              className="!bg-[#1A1D2D]/80 !border-white/10 !shadow-lg rounded-lg overflow-hidden backdrop-blur-xl"
              maskColor="rgba(11, 13, 20, 0.8)"
              nodeColor="#6366f1"
              style={{ backgroundColor: 'transparent' }}
            />
          </ReactFlow>
        </div>

        <InspectorPanel selectedNode={selectedNode} />
      </div>

      <BottomDrawer />
      <VersionHistoryPanel />
    </div>
  );
}

export function VisualCanvas() {
  const { data: session, isPending } = authClient.useSession();
  const organizationId = session?.user.organizationId;
  const contextKey =
    !isPending && session?.session.id && organizationId
      ? `${session.session.id}:${session.user.id}:${organizationId}`
      : null;
  return (
    <ReactFlowProvider>
      <CanvasInner key={contextKey ?? 'signed-out'} contextKey={contextKey} />
    </ReactFlowProvider>
  );
}
