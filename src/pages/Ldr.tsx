import { LdrAccountIntelligence } from '../features/market-intelligence/components/LdrAccountIntelligence.js';
// Escopo P02 (o CSS vive em LdrAccountIntelligence; aqui só a classe de escopo)
import '../features/market-intelligence/components/p02-titles.css';

export function Ldr() {
  return (
    <div className="p02-surface flex h-full min-h-0 flex-col bg-surface">
      <div className="min-h-0 flex-1 overflow-auto">
        <LdrAccountIntelligence />
      </div>
    </div>
  );
}
