import { randomUUID } from 'node:crypto';
import { metrics } from '@opentelemetry/api';
import client from 'prom-client';

/** Recorte estrutural do inventário (sem importar o serviço: sem ciclo). */
export interface AutomationCleanupPurgeInventoryMetricsInput {
  organizationId: string;
  scannedDescriptors: number;
  scannedMarkers: number;
  truncated: boolean;
  eligibleDescriptorIds: string[];
  eligibleMarkerIds: string[];
  blockedPending: number;
  notYetEligible: number;
  unresolvedMarkerIds: string[];
  unreadableMarkers: number;
  oldestEligibleAt: string | null;
}

/**
 * Métricas Prometheus do inventário de lineage/expurgo do cleanup de
 * automações (classe efêmera append-only). Antes, candidatos a expurgo,
 * marcadores órfãos/ilegíveis e leitura truncada só existiam como log
 * condicional da varredura — sem série, Ayla/Íon não tinham como alertar
 * acúmulo nem lineage quebrada. Gauge (não counter): é retrato do último
 * inventário throttled por tenant, atualizado a cada inventário inclusive
 * com zero, para série antiga não ficar congelada em valor positivo.
 * `tenant` segue o padrão das demais métricas por organização do repo.
 * Guard de registro duplicado: mesmo padrão de
 * `src/features/integrations/bitrix/service/metrics.ts`.
 *
 * Tenant que some da descoberta tem a série removida na varredura que
 * confirmou a ausência (`pruneAutomationCleanupPurgeInventoryTenants`):
 * sem isso, valor positivo congelado dispararia as regras (`for: 2h`)
 * para sempre para tenant morto. Gauge é por processo: réplica sem a
 * trava da varredura não atualiza nem poda, e `max by (tenant, ...)`
 * seguraria o retrato velho dela — por isso cada inventário também
 * publica o carimbo (`..._last_timestamp_seconds`) e as regras só
 * contam série cuja mesma instância inventariou há < 90min (throttle
 * de inventário é 1h; frescor < `for: 2h` para retrato congelado nunca
 * completar a janela de disparo sozinho). Se nenhuma réplica
 * inventariar, o mesmo carimbo alimenta as regras de ausência
 * (parado por tenant / série que some com relógio ancorado no último
 * carimbo via `last_over_time` / série que nunca existiu) para a guarda
 * de frescor não virar silêncio cego nem o sumiço reiniciar o relógio.
 * Sumiço de UM tenant com outros vivos é indistinguível de poda legítima
 * sem sinal na fonte: a poda publica tombstone
 * (`..._pruned_timestamp_seconds`, epoch da poda confirmada) e a regra
 * por tenant alerta quem sumiu sem tombstone >= último carimbo. Tenant
 * que volta a inventariar remove o tombstone (carimbo novo vence a poda
 * antiga). Tombstone é por processo como o resto: restart perde o
 * tombstone, mas também perde as séries — tenant morto não republica e
 * o `last_over_time` da regra só enxerga 3h. Poda seguida de restart
 * antes do primeiro scrape do tombstone perderia o sinal com o carimbo
 * ainda retido no Prometheus: a regra por tenant só dispara se todo
 * processo vivo já existia no último inventário do tenant (idade do
 * carimbo menor que o menor `process_uptime_seconds` das instâncias
 * desta aplicação, casadas por `job+instance` sem filtrar nome do job
 * do Prometheus), então restart posterior ao carimbo suprime o falso
 * positivo. A identidade da instância é a série
 * `automation_cleanup_process_info`, publicada na importação deste
 * módulo (antes de qualquer inventário): réplica que restartou e ainda
 * não inventariou (descoberta falhando, trava não adquirida) entra na
 * guarda mesmo sem publicar carimbo, e outro serviço com o mesmo label
 * `instance` em outro job não entra. Os dois endpoints /metrics da
 * aplicação (`src/bootstrap/observability.ts` e
 * `src/bootstrap/workerServer.ts`) importam este módulo, então processo
 * que expõe métricas sem importar o motor (worker de outro domínio)
 * também publica a identidade desde a partida. Entrypoint novo com
 * endpoint próprio fora dos dois bootstraps não escapa em silêncio:
 * gate estático no teste de contrato reprova todo arquivo que expõe
 * métricas do processo sem importar este módulo — registry do
 * prom-client direto, biblioteca que encapsula o registry
 * (middleware/agregador/registry passado a exporter) ou exporter de
 * métricas OTLP/Prometheus do OTEL (`src/lib/tracing.ts` importa este
 * módulo pelo mesmo motivo). O caminho OTLP não carrega série
 * prom-client: o alvo do collector (:9464) não teria identidade nem
 * `process_uptime_seconds`, e job/instance do collector são iguais
 * para toda réplica que empurra OTLP — por isso identidade e uptime
 * também saem pelo meter OTEL (`registerAutomationCleanupOtelMetrics`,
 * observable gauges com o mesmo `service_instance_id` único por
 * processo) e a guarda aceita esse ramo casado por
 * job+instance+service_instance_id ao lado do ramo prom-client. O
 * inventário por tenant inteiro (rows/age/carimbo/tombstone) também
 * sai pelo mesmo meter, com tenant (+kind) e o mesmo
 * `service_instance_id`: sem isso, Prometheus que scrapeia só o
 * collector enxerga a instância mas nenhuma regra por tenant
 * dispara. Os callbacks leem o estado espelhado deste módulo (o
 * mesmo retrato publicado no prom-client), então inventário
 * registrado antes do provider aparece no primeiro export. Poda
 * confirmada observa NaN em rows/age/carimbo: o SDK cumulative
 * retém datapoint não observado (provado em teste), então só parar
 * de observar congelaria o último retrato no collector; NaN faz as
 * comparações das regras falsas sem disparar para tenant morto, e
 * resta o tombstone como sinal da poda. Cardinalidade OTLP: o SDK
 * limita datapoints por instrumento (default 2.000) e `rows` emite
 * 9 kinds por tenant — sem view própria, o inventário colapsava a
 * partir de ~222 tenants num datapoint `otel.metric.overflow=true`
 * sem tenant, enquanto age/carimbo (1/tenant) seguiam até 2.000:
 * tenant além do limite sumia das regras de conteúdo em silêncio.
 * `automationCleanupOtelViews()` (passada ao NodeSDK por quem sobe o
 * tracing) escopa o limite ao meter do cleanup com capacidade em
 * tenants (default 2.000, env
 * `AUTOMATION_CLEANUP_OTEL_TENANT_CAPACITY`): `rows` ganha 9x+1 e os
 * demais gauges 1x+1 (o +1 é a vaga do próprio datapoint de
 * overflow, que conta no limite do SDK), alinhando todos à mesma
 * quantidade de tenants completos.
 * Estourada a capacidade, o overflow segue existindo como datapoint
 * próprio e a regra `AutomationCleanupOtelCardinalityOverflow`
 * alerta — inclusive porque datapoint de tenant podado retido no
 * cumulative segue ocupando vaga até o restart. Temporality delta
 * não evicta essa vaga no sdk-metrics 3.1.1 (provado em teste de
 * confronto: o memo de cardinalidade retém o hash de atributos
 * mesmo sem observação nova); evicção de verdade exige recriar
 * provider/instrumento do cleanup ou correção do SDK, decisão Íon.
 * Por isso o exporter em `src/lib/tracing.ts` fixa cumulative
 * explicitamente: a env
 * `OTEL_EXPORTER_OTLP_METRICS_TEMPORALITY_PREFERENCE=delta` não pode
 * trocar a temporality por baixo das regras (collector sem
 * deltatocumulative; gauge delta tende a cair no exporter
 * Prometheus e o alvo :9464 cega sem liberar vaga nenhuma). O
 * reader entra por `metricReaders` (plural) no NodeSDK: a chave
 * singular é ignorada pelo sdk-node 0.301.2 e o reader real vinha
 * do env, com o pin em config morta — gate no teste de contrato
 * reprova exporter OTLP sem pin (inclusive construído por alias
 * renomeado de import/destructuring/atribuição, com o enum de
 * temporality também renomeado), NodeSDK sem `metricReaders`
 * explícito e exporter/reader vindo pronto de factory/re-export
 * de outro módulo sem construção pinada provada neste arquivo
 * (variável local ou factory local retornando pinado passam;
 * factory condicional só passa com todo ramo possível pinado;
 * factory com parâmetro só passa com argumento pinado provado,
 * parâmetro sombreando o pinado não prova; factory com branches
 * só passa com todo caminho retornando pinado — atribuição em
 * if/else/switch, retorno só num ramo, switch sem default e
 * reatribuição posterior ao pinado não provam; factory/variável
 * homônima em outro escopo não prova nem pune o binding do uso —
 * declaração pinada em função/bloco alheio não cobre homônima
 * desconhecida, sombra desconhecida em bloco/catch/for não
 * substitui o valor externo retornado e reatribuição posterior
 * desconhecida da factory não prova; `arguments[n]` de função
 * não-arrow só prova pelo argumento real da chamada — arrow de
 * topo não tem `arguments` próprio, arrow aninhada herda o da
 * função que a contém, default não entra em `arguments` e
 * mutação do índice só prova pelo valor mutado em todo caminho
 * possível, preservando os demais índices; chave dinâmica só
 * prova com constante provada no ponto do acesso/mutação, delete
 * sem reposição e mutação que pode não acontecer não provam;
 * `arguments.length` como valor só prova com comprimento da
 * chamada provado — spread desconhecido não prova chave derivada
 * dele, mutar length muda o spread sem apagar índice presente e
 * índice além do length não entra no spread; `arguments.callee`/
 * `caller` lançam em strict mode, não provam factory recursiva
 * nem fallback, e mutá-los não prova a leitura seguinte;
 * descriptor de `arguments` só prova pelo `value` real de
 * `length`/índice (callee/caller são accessor thrower sem value,
 * chamar getter/setter do descriptor lança e não prova a leitura
 * seguinte, `Object`/`Reflect` sombreados não provam; o mapa de
 * `Object.getOwnPropertyDescriptors` prova pelo mesmo descriptor
 * por chave, chave ausente só cai no fallback com `?.`,
 * `Reflect` não tem a forma plural e o rest de destructuring do
 * mapa prova só pelas entradas restantes — chave já extraída sai
 * do rest e chamar getter/setter pelo rest, inclusive rest de
 * parâmetro, parâmetro simples recebendo o mapa e derivado local
 * deles, lança igual, inclusive dentro de closure invocada/IIFE
 * e de closure passada a helper/callback que a invoca (helper
 * local/inline que chama o parâmetro, callback síncrono de array
 * e helper desconhecido que recebe a closure; helper que só
 * guarda/devolve, agendamento async, closure só definida, async
 * não aguardada ou parâmetro sombra não lança no caminho atual);
 * método de objeto/classe como factory ou closure prova pelo corpo
 * resolvido com o receptor da chamada — método extraído perde o
 * receptor, override/spread/herança valem pela definição vigente,
 * campo/construtor/getter/setter/bloco estático que chamam o
 * thrower lançam na construção/acesso, método async só lança se
 * aguardado e generator só se iterado, com os correspondentes
 * benignos passando; exit em `finally` sobrescreve o try/catch
 * (return do finally vale sobre return/throw do try,
 * break/continue definitivo no finally suprime return/throw do
 * try/catch e segue depois do loop/switch externo — inclusive
 * ramo misto return/throw × break; break condicional ou de
 * loop/switch/bloco rotulado interno ao finally não suprime,
 * throw no finally só impede a entrega, mutação antes do throw é visível
 * no catch e mutação de membro no finally atinge o objeto já
 * retornado por referência, inclusive via alias do objeto
 * (cadeia, condicional, extraído de objeto/array, getter, função
 * que o devolve) e via closure invocada no finally (helper por
 * parâmetro, método, call/bind, callback de helper desconhecido,
 * IIFE, generator iterado — por segmentos entre yields: yield em
 * finally suspende e a mutação posterior roda na iteração
 * seguinte, return()/throw() suspenso no try executam o finally
 * e suspenso no yield dele pulam o resto, sem iniciar não
 * executam o corpo, yield condicional pode entrar no finally já
 * na primeira iteração, yield* delega o avanço, iteração até o
 * fim (for-of/spread/Array.from) executa tudo, async generator
 * idem com for await/Array.fromAsync até o fim e continuação
 * pós-await rodando sem aguardar o next() (for-of/spread/
 * Array.from não iteram async, break imediato em for-await é
 * uma iteração + return() e Symbol.asyncIterator devolve o
 * próprio iterador) e o estado de avanço
 * do iterador guardado atravessa setup/try, closure e finally
 * (avanço dividido entre eles, alias, return()/throw() prévios e
 * avanço condicional contam como possibilidades; iterador
 * esgotado ou reatribuído fresco não muta no avanço seguinte);
 * closure guardada
 * em array/objeto invocada por chave dinâmica desconhecida pode
 * selecionar qualquer membro do container (literal, guardado,
 * alias, aninhado, condicional, retorno de função, spread,
 * atribuição de membro/push/Object.assign, extraída antes,
 * call/apply/bind, Reflect.get, Object.values e destructuring
 * computado), enquanto chave constante conhecida seleciona só o
 * membro dela; closure guardada em Map/WeakMap/Set idem pelo
 * get por chave constante/dinâmica, set/add no setup ou no
 * finally, alias/condicional/retorno/subclasse, extraída,
 * call/apply/bind e spread/Array.from/values().next() por índice
 * constante/dinâmico e iteração de valores invocando a guardada
 * (for-of sobre values/entries/Set/array guardado ou derivado,
 * forEach de Map/Set/lista derivada e map/filter/find/reduce/sort
 * de lista derivada chamam o callback com cada elemento),
 * enquanto chave constante benigna/ausente,
 * delete/clear/sobrescrita benigna no setup, construtor sombreado,
 * iterar sem invocar, callback benigno, break imediato, iterar
 * só chaves e guardar sem invocar (set/add não invocam) provam —
 * e remoção do guardado no finally antes da invocação também
 * (delete/clear de Map/Set, pop/shift/splice do único elemento,
 * delete de membro, substituição benigna na mesma chave e helper
 * único conhecido que remove, em ordem reta e inclusive iterando
 * depois da remoção; remoção depois da invocação, condicional,
 * com re-guardar depois, extração retida ou lista derivada antes
 * da remoção seguem reprovando). Atribuição condicional do
 * guardado substituindo benigno (if/else/switch/ternário/lógico/
 * destructuring, em variável/container/membro/coleção, no setup
 * ou no finally antes da invocação, inclusive via helper
 * invocado) e atribuição lógica que troca/preenche conforme a
 * semântica (&&= sobre truthy, ||=/??= sobre ausente/nullish)
 * reprovam; condicional só com benignos, lógica que não troca o
 * valor atual e substituição benigna incondicional depois provam;
 * chave símbolo/computada com efeito (variável string/símbolo,
 * literal computado, método/getter por símbolo, Object.assign/
 * defineProperty(s)/Reflect.set, chave desconhecida e efeito na
 * chave de atribuição/invocação) reprova quando pode selecionar
 * o mutante, enquanto delete/substituição benigna pela mesma
 * chave, símbolo fresco/distinto e Symbol.for distinto provam;
 * container em membro (Map/WeakMap/Set/lista/objeto aninhado em
 * `box.map`/`box.inner.run`, alias da raiz, destructuring do
 * container, Object.assign no membro e helper conhecido que
 * instala) reprova quando a invocação pelo mesmo caminho pode
 * selecionar o mutante, enquanto remoção/substituição ordenada
 * no finally pelo caminho (delete/clear/pop/length/delete do
 * membro/container substituído) antes da invocação e sem
 * extração retida prova; coleção/container com guardada
 * entregue a helper desconhecido (chamada direta/método/new/
 * call/apply/bind, tag desconhecida, callback desconhecido de
 * iteração e escape no setup/try antes do return) reprova
 * porque o helper pode enumerar/recuperar e invocar a guardada,
 * enquanto helper conhecido benigno, coleção benigna,
 * remoção/substituição ordenada antes da entrega, WeakMap sem
 * a chave e guardar/converter sem invocar (new Map/Set,
 * Object.assign/freeze, concat de coleção conhecida) provam;
 * rest de array além do índice 0 é cópia snapshot dos elementos
 * restantes na posição da desestruturação (inclusive aninhado,
 * por atribuição, parâmetro, for-of e sobre Set/Map/generator/
 * Proxy) e invocar ou entregar a guardada dele reprova, remoção
 * posterior na fonte não apaga a cópia, enquanto guardada
 * extraída antes do rest, rest só benigno, remoção/substituição
 * no próprio rest e desestruturação depois de pop/shift na
 * fonte provam; Array.from(fonte, mapFn, thisArg) invoca mapFn
 * por elemento na hora (fn => fn() sobre coleção guardada, mapFn
 * sendo a própria guardada, conhecido/desconhecido, alias/
 * bracket, thisArg e já no setup/try reprovam) e o resultado é
 * mapFn(elemento) — identidade e () => mutate entregam a
 * guardada invocável depois, enquanto mapFn que não invoca o
 * elemento, fonte benigna/vazia provada, mapFn undefined e
 * resultado transformado para benigno provam; Promise.resolve/
 * reject(guardada) não invoca sozinho, mas entrega o valor
 * resolvido/rejeitado ao callback de then/catch e ao await
 * (direto, guardada em variável/membro, alias/bracket de
 * resolve, coleção/container/array resolvidos, callback
 * conhecido/desconhecido/bind, cadeia identidade ou () =>
 * guardada, já no setup/try e finally como callback invocado
 * sem valor reprovam), enquanto resolver sem consumir,
 * callback que não invoca, valor benigno, cadeia transformada
 * para benigno, finally benigno, then(undefined) e Promise
 * sombreado localmente provam; combinadores Promise.all/
 * allSettled/race/any entregam a guardada ao callback/await
 * (all/allSettled como array na ordem da fonte, allSettled
 * embrulhado em status/value|reason, race/any como valor
 * direto, rejeição de all/race como razão no catch, any
 * ignorando rejeição havendo cumprimento, elemento não
 * promise assimilado, fonte Set/variável, alias/bracket/
 * globalThis e já no setup/try reprovam), enquanto combinar
 * sem consumir, callback que não invoca, valor benigno,
 * fonte vazia (race vazio nunca liquida), any só com
 * rejeição e Promise sombreado localmente provam; thenable
 * assimilado (Promise.resolve/await/combinador/retorno de
 * callback/then direto) invoca o getter e o método then com
 * resolve/reject — o primeiro settlement entrega a guardada ao
 * then/catch/await, mutação dentro do then/getter e then sendo
 * a própria guardada reprovam mesmo sem consumir, enquanto
 * resolve benigno, then não-callable/ausente, primeira
 * resolução benigna vencendo, throw sem entrega e Promise
 * sombreado provam; subclasse de Promise (extends Promise/
 * globalThis.Promise, alias da classe, sub-subclasse, classe
 * expressão/inline) herda executor, estáticos resolve/reject/
 * combinadores e then/catch/finally do builtin — executor que
 * resolve/rejeita com a guardada, estático herdado, assimilação
 * da instância, cadeia identidade, bracket, await e mutação
 * direta no executor reprovam, e override local de construtor/
 * estático/then vale pelo corpo dele (repassar o executor ao
 * super ou entregar a guardada ao callback reprova), enquanto
 * valor benigno, estático sem consumir, callback que não invoca,
 * override que substitui por benigno, construtor que ignora o
 * executor, executor que nunca liquida, combinador vazio,
 * finally benigno, Promise sombreado localmente e subclasse de
 * classe local benigna provam; species/Proxy sobre subclasse:
 * then/catch/finally constroem a derivada pela Symbol.species
 * (getter que muta, construtor da species que muta e then da
 * species na cadeia reprovam), campo/getter then de instância
 * vale pelo corpo, Proxy transparente/delegante sobre classe/
 * instância atravessa ao target e trap get/construct
 * customizada vale pelo retorno/corpo dela, enquanto species
 * Promise, species sem encadear, Proxy com valor benigno e
 * campo then benigno provam; mutação posterior do protótipo/
 * classe (atribuição/bracket/alias, defineProperty/assign/
 * Reflect.set/defineProperty/__defineGetter__ em
 * Sub.prototype/Sub, estático e Symbol.species redefinidos,
 * setPrototypeOf/__proto__ de Sub.prototype, da instância e de
 * Sub) vale pelo estado vivo no uso — entregar a guardada ou
 * mutar no corpo reprova —, enquanto override benigno/apagado,
 * protótipo trocado pelo builtin, mutação de outra classe e
 * estático/species benignos provam; Proxy revogável sobre
 * subclasse/instância (desestruturado, r.proxy, inline)
 * atravessa ao target e trap get/construct do handler vale
 * pelo retorno/corpo, inclusive handler vivo mutado, enquanto
 * revogado antes do uso lança sem entregar/invocar e Proxy
 * sombreado provam, e método extraído antes da revogação
 * (then/catch/finally/resolve/combinador, desestruturação,
 * bracket, alias) segue vivo valendo pelo receiver de
 * call/apply/Reflect.apply/bind — receiver válido entrega,
 * revogado/inválido e chamada direta do builtin lançam sem
 * entregar, override/trap customizado extraído vale pelo
 * corpo ignorando o receiver e extrair depois do revoke não
 * retém, inclusive guardado em container/coleção
 * (objeto/array/Map/Set, atribuição/push/set/add, aninhado,
 * alias/spread, desestruturação e bound guardado) e
 * recuperado depois do revoke — inclusive por iterador/
 * enumeração (values/keys/entries/Symbol.iterator +
 * next().value, iterador guardado, desestruturação do
 * iterador/resultado, Object.values/entries, Array.from/
 * spread do iterador e for-of sobre a coleção; iterador
 * fresco devolve o primeiro, guardado qualquer elemento;
 * holder guardado só por atribuição em chave nova ou
 * substituição de chave existente, via alias, Object.assign,
 * defineProperty/defineProperties/Reflect.defineProperty
 * enumerável ou Reflect.set, inclusive enumerable dinâmico
 * (flag conhecida, shorthand/computed/spread, descriptor em
 * variável e getter valem pelo valor; desconhecido pode
 * enumerar) e descriptor devolvido por função conhecida
 * (factory local/método/alias/bind/IIFE/aninhada, parâmetro
 * ligando valor/enumerable inclusive default e
 * desestruturado, retorno condicional mesclado, spread do
 * retorno e defineProperties com descriptors da função
 * valem pelo objeto devolvido; invocar a factory antes do
 * revoke retém o container, depois lança no corpo e não
 * retém, e getter do descriptor só extrai na enumeração;
 * factory async aguardada (await/then, método, bind,
 * defineProperties) vale pelo descriptor resolvido, com
 * extração síncrona até o primeiro await retendo e extração
 * depois dele não retendo após revoke síncrono; factory
 * generator/async generator vale pelo yield/return entregue
 * (next().value, iterador guardado, desestruturação,
 * for-of/for-await, Array.from, yield* e método), inclusive
 * yield com local intermediário (desc/value/enumerable,
 * parâmetro, mutação de membro direta/aninhada, delete/
 * Reflect.deleteProperty, defineProperty/defineProperties/
 * Reflect.defineProperty sobre o local, return), yield condicional
 * ou em loop (if/else, ternário, switch, try/catch,
 * while/for/do-while) e yield em expressão complexa
 * (argumento, ternário/lógico/??, vírgula, array/objeto,
 * membro/chave computada, template/spread/new/tagged,
 * desestruturação/default, atribuição composta/lógica,
 * header de if/while/for/for-of/switch/do-while,
 * throw/return composto, yield aninhado e yield* em
 * expressão, yield no default da desestruturação do catch
 * quando o membro lançado é undefined, descriptor via
 * default de parâmetro do generator (simples/desestruturado,
 * método de objeto/classe) e campo/atribuição em static
 * block de classe) elevado à posição e à guarda em que avalia,
 * com efeito anterior da mesma expressão e primeiro passo
 * exaustivo podando os seguintes, valendo pelo estado do
 * passo entregue,
 * com a extração no next/iteração antes do revoke retendo e
 * invocar sem iterar não retendo),
 * entra na enumeração pelo estado vivo) —,
 * enquanto membro substituído/removido, chave benigna,
 * descriptor não-enumerável em chave nova ou tornado
 * não-enumerável, Promise/iterador/async iterador direto
 * como descriptor (sem value/enumerable próprios),
 * descriptor async/generator não-enumerável ou benigno,
 * local/ramo de yield não-enumerável ou benigno, ramo morto
 * (inclusive curto-circuito/optional chain/logical assignment
 * e case posterior a case que já casa), yield em expressão
 * benigno/não-enumerável, return de generator via for-of e
 * primeiro yield benigno com descriptor só no segundo,
 * primeiro elemento benigno do iterador fresco, delete de
 * value/enumerable, sobrescrita benigna/não-enumerável via
 * defineProperty/mutação aninhada e guardar depois do
 * revoke provam;
 * tagged
 * template invoca a tag como chamada
 * (strings + substituições — direta, método, chave dinâmica/
 * constante, container inline, extraída, retorno de função, bind,
 * condicional, getter, Reflect.get/apply, Object.values,
 * destructuring computado e closure entregue em substituição a
 * tag desconhecida), enquanto generator como tag só cria o
 * iterador e tag conhecida que não invoca a closure da
 * substituição não muta; alias via Proxy atravessa ao target
 * (sem trap de escrita ou com trap que repassa — trap que engole
 * bloqueia só aquela operação, set × deleteProperty, e trap
 * get/set/deleteProperty que devolve/muta o retornado reprova,
 * inclusive Proxy.revocable; sobre coleção/container, trap get
 * delegante com bind/Reflect.get, parcial que finge método ou
 * trata Symbol.iterator, customizada que devolve a guardada,
 * handler desconhecido ou vivo mutado depois da criação e
 * apply/construct de função reprovam, guardado/removido via
 * Proxy é visto pelo target e vice-versa, enquanto get benigno,
 * método fingido que não guarda, remoção ordenada via Proxy
 * transparente/delegante e Proxy revogado provam — extraído
 * antes da revogação segue valendo), Object.create só aliasa pelo
 * descriptor value/get/set (escrever no filho de
 * Object.create(readers) cria propriedade própria) e classe
 * aliasa por campo/construtor (inclusive parâmetro)/static/
 * getter e método/setter invocado (inclusive herdado, expressão
 * de classe e construção inline), enquanto campo/método de cópia
 * e override benigno em subclasse não mutam; cópia
 * spread/slice, sombra, closure não invocada e generator não
 * iterado não mutam o retorno));
 * closure que muta o capturado e lança
 * via thrower entrega o valor mutado ao catch que retorna a
 * variável, e mutação depois de exit definitivo no mesmo corpo
 * (thrower/throw/return/finally, inclusive aninhado em bloco, if
 * de condição constante — inclusive composta primitiva sem
 * identificador avaliado/chamada/atribuição (`true && true`,
 * `1 === 1`, curto-circuito com lado morto não avaliado decide,
 * lado desconhecido avaliado não; discriminante/case de switch
 * compostos casam por igualdade estrita do valor primitivo,
 * case desconhecido antes do que casa impede decidir, segmento
 * posterior só executa por fallthrough e loop de condição
 * constante falsa não executa o corpo) — ou com os dois ramos
 * saindo, switch com
 * default e todos os caminhos saindo sem break, loop infinito ou
 * do-while cujo corpo sai sem break, e dentro do mesmo bloco ou
 * case depois do exit) é inalcançável e não contamina — exit
 * condicional, switch sem default ou com break alcançável e loop
 * que pode não entrar ou sair por break seguem contaminando;
 * thrower e mutação no mesmo statement via vírgula seguem a ordem
 * esquerda→direita (thrower definitivo antes da mutação a torna
 * inalcançável, inclusive entre parênteses, em cadeia, argumentos,
 * array, init, return, for-init, condição de if/ternário e
 * finally, e como primeiro operando de &&/||/ternário; mutação
 * antes do thrower, thrower condicional, referência sem chamada,
 * closure não invocada, mutação no catch/else e atribuição fora
 * de subexpressão guardada seguem contaminando; thrower guardado
 * em subexpressão vírgula/lógica com mutação inalcançável na mesma
 * subexpressão segue conservador);
 * optional chain
 * sobre chave já extraída do rest não lança) em
 * qualquer arquivo varrido.
 * Tenant registrado e podado antes da primeira coleta OTEL não
 * observa NaN nem tombstone pelo meter: não existe datapoint
 * positivo dele no SDK para apagar nem carimbo exportado para a
 * regra excluir, e observar alocaria vaga cumulative permanente
 * capaz de empurrar tenant vivo para o overflow. Quem já foi
 * coletado ativo neste processo segue observando NaN + tombstone
 * em toda poda — inclusive se voltar e for podado de novo antes da
 * coleta seguinte, reusando a vaga já retida sem alocar outra.
 * Registro é pós-provider (instrumento criado antes do MeterProvider
 * global não liga no @opentelemetry/api 1.10, sem proxy): quem sobe o
 * SDK chama o registro depois do start; importar o módulo não basta
 * no caminho OTLP. Réplica antiga
 * sem a série de identidade segue contando pelo carimbo. Tombstone expira na
 * fonte após 3h (a última amostra retida cobre mais 3h de
 * `last_over_time`, além do fim da janela do carimbo): cardinalidade
 * limitada aos tenants podados na janela, não uma série por tenant
 * morto para sempre neste processo.
 * Regras de alerta sobre estas séries existem em
 * `infrastructure/observability/alert.rules.yml` (grupo
 * `birthhub-360.automacoes-cleanup.ativos-hoje`, contrato provado em
 * `__tests__/automation-cleanup-alert-rules.test.ts`); limiares/canal de
 * notificação seguem validação do Íon 95 e expurgo físico segue
 * Ayla/Olavo (decisão/migration do trigger).
 */
export const automationCleanupPurgeInventoryRows =
  (client.register.getSingleMetric('automation_cleanup_purge_inventory_rows') as
    | client.Gauge<'tenant' | 'kind'>
    | undefined) ??
  new client.Gauge({
    name: 'automation_cleanup_purge_inventory_rows',
    help: 'Linhas do inventário de lineage/expurgo do cleanup de automações no último inventário por tenant, por tipo (eligible_descriptor, eligible_marker, blocked_pending, not_yet_eligible, unresolved_marker, unreadable_marker, scanned_descriptor, scanned_marker, truncated).',
    labelNames: ['tenant', 'kind'] as const,
  });

export const automationCleanupPurgeInventoryAgeSeconds =
  (client.register.getSingleMetric('automation_cleanup_purge_oldest_eligible_age_seconds') as
    | client.Gauge<'tenant'>
    | undefined) ??
  new client.Gauge({
    name: 'automation_cleanup_purge_oldest_eligible_age_seconds',
    help: 'Idade em segundos do candidato a expurgo mais antigo do cleanup de automações por tenant (0 quando não há candidato).',
    labelNames: ['tenant'] as const,
  });

export const automationCleanupPurgeInventoryLastTimestampSeconds =
  (client.register.getSingleMetric('automation_cleanup_purge_inventory_last_timestamp_seconds') as
    | client.Gauge<'tenant'>
    | undefined) ??
  new client.Gauge({
    name: 'automation_cleanup_purge_inventory_last_timestamp_seconds',
    help: 'Epoch em segundos do último inventário de lineage/expurgo do cleanup de automações por tenant neste processo (frescor para as regras ignorarem réplica velha).',
    labelNames: ['tenant'] as const,
  });

export const automationCleanupPurgeInventoryPrunedTimestampSeconds =
  (client.register.getSingleMetric('automation_cleanup_purge_inventory_pruned_timestamp_seconds') as
    | client.Gauge<'tenant'>
    | undefined) ??
  new client.Gauge({
    name: 'automation_cleanup_purge_inventory_pruned_timestamp_seconds',
    help: 'Epoch em segundos da poda confirmada das séries do inventário do cleanup de automações por tenant neste processo (tombstone: distingue tenant morto podado de série que sumiu sem poda).',
    labelNames: ['tenant'] as const,
  });

/**
 * Identidade do processo para a guarda de restart da regra por tenant:
 * publicada na importação do módulo, antes de qualquer inventário, para
 * a réplica que restartou e ainda não inventariou (descoberta falhando,
 * trava não adquirida) contar no menor uptime mesmo sem carimbo. Sem
 * rótulos próprios: job/instance vêm do scrape do Prometheus.
 */
export const automationCleanupProcessInfo =
  (client.register.getSingleMetric('automation_cleanup_process_info') as
    | client.Gauge<string>
    | undefined) ??
  new client.Gauge({
    name: 'automation_cleanup_process_info',
    help: 'Identidade do processo do cleanup de automações (1 desde a importação do módulo, antes de qualquer inventário; escopa a guarda de restart da regra de tenant sumido às instâncias desta aplicação).',
  });
automationCleanupProcessInfo.set(1);

/**
 * Identidade + uptime pelo meter OTEL, para o alvo do otel-collector
 * (:9464) enxergar a instância: série prom-client não atravessa o
 * OTLP, e job/instance do collector são iguais para toda réplica que
 * empurra métricas — sem um atributo único por processo, réplicas
 * colapsam na mesma série e restart de uma não aparece no menor
 * uptime. Os dois observable gauges carregam o mesmo
 * `service_instance_id` (UUID gerado na partida do processo) e a
 * guarda de restart casa o ramo OTLP por
 * job+instance+service_instance_id. Nome sem unidade OTEL de
 * propósito: o exporter Prometheus do collector não deve acrescentar
 * sufixo sobre o `_seconds` já presente no nome.
 *
 * Registro pós-provider e idempotente: no @opentelemetry/api 1.10 não
 * há proxy de meter — instrumento criado antes do MeterProvider
 * global fica noop para sempre (provado em teste com exporter em
 * memória). Quem sobe o SDK (`src/lib/tracing.ts`) chama isto depois
 * do start; chamada com provider ainda noop não marca registrado,
 * para uma chamada posterior pós-provider ainda ligar.
 */
const otelServiceInstanceId = randomUUID();
let otelMetricsRegistered = false;

/**
 * Estado espelhado do inventário por tenant para os observable gauges
 * OTEL: mesmo retrato publicado nos gauges prom-client, lido no
 * callback de coleta. Guardar o estado (em vez de só observar no
 * registro do inventário) faz inventário anterior ao provider
 * aparecer no primeiro export e poda confirmada sumir do export
 * seguinte sem série congelada no collector.
 */
interface OtelPurgeInventoryTenantState {
  rows: Record<string, number>;
  ageSeconds: number;
  lastTimestampSeconds: number;
}
const otelPurgeInventoryTenants = new Map<string, OtelPurgeInventoryTenantState>();

/**
 * Tenants já coletados ativos por algum callback OTEL neste processo:
 * só eles têm datapoint positivo no SDK para a poda apagar com NaN (e
 * carimbo exportado para o tombstone excluir da regra). Tenant podado
 * antes da primeira coleta não observa NaN/tombstone OTEL — alocar
 * esses datapoints cumulative sem retrato prévio só consome vaga da
 * view e pode gerar overflow para tenant vivo. A entrada nunca sai:
 * o datapoint retido também não é evictado neste processo, então
 * tenant que volta e é podado de novo antes da coleta seguinte
 * precisa do NaN/tombstone reusando a mesma vaga. O conjunto cresce
 * só com tenant que já ocupa vaga retida no SDK.
 */
const otelCollectedPurgeInventoryTenants = new Set<string>();

/**
 * View de cardinalidade dos instrumentos OTEL do cleanup, para quem
 * sobe o SDK (`src/lib/tracing.ts`) passar ao NodeSDK. Estrutural de
 * propósito (sem importar sdk-metrics neste módulo): o NodeSDK aceita
 * `ViewOptions[]` e estes campos são o recorte usado.
 *
 * Capacidade é em tenants, não em datapoints: `rows` emite 9 kinds
 * por tenant (PURGE_INVENTORY_ROW_KINDS) e os demais gauges 1 por
 * tenant, então o limite de `rows` é 9x o dos demais, sempre +1
 * porque o datapoint de overflow conta no limite do SDK (sem o +1,
 * o último tenant dentro da capacidade perderia um kind para a vaga
 * do overflow) — sem isso, o
 * default do SDK (2.000 datapoints/instrumento) colapsava `rows` a
 * partir de ~222 tenants num datapoint de overflow sem tenant,
 * enquanto age/carimbo seguiam até 2.000 tenants. Default de 2.000
 * tenants alinha com o default do SDK para os gauges de 1/tenant;
 * operação com mais tenants sobe
 * `AUTOMATION_CLEANUP_OTEL_TENANT_CAPACITY` sem mudar código (teto de
 * sanidade de 100.000 tenants: datapoint retido no cumulative é
 * memória do processo). Overflow além da capacidade não some em
 * silêncio: vira datapoint `otel.metric.overflow=true` e a regra
 * `AutomationCleanupOtelCardinalityOverflow` alerta.
 */
export interface AutomationCleanupOtelView {
  meterName: string;
  instrumentName: string;
  aggregationCardinalityLimit: number;
}

const OTEL_TENANT_CAPACITY_DEFAULT = 2_000;
const OTEL_TENANT_CAPACITY_MAX = 100_000;

export function automationCleanupOtelViews(tenantCapacity?: number): AutomationCleanupOtelView[] {
  const fromEnv = Number(process.env.AUTOMATION_CLEANUP_OTEL_TENANT_CAPACITY);
  const requested =
    tenantCapacity ??
    (Number.isFinite(fromEnv) && fromEnv > 0 ? fromEnv : OTEL_TENANT_CAPACITY_DEFAULT);
  const capacity = Math.min(
    OTEL_TENANT_CAPACITY_MAX,
    Math.max(1, Math.floor(requested) || OTEL_TENANT_CAPACITY_DEFAULT),
  );
  const view = (instrumentName: string, aggregationCardinalityLimit: number) => ({
    meterName: 'birthhub-automations-cleanup',
    instrumentName,
    aggregationCardinalityLimit,
  });
  return [
    view('automation_cleanup_purge_inventory_rows', capacity * 9 + 1),
    view('automation_cleanup_purge_oldest_eligible_age_seconds', capacity + 1),
    view('automation_cleanup_purge_inventory_last_timestamp_seconds', capacity + 1),
    view('automation_cleanup_purge_inventory_pruned_timestamp_seconds', capacity + 1),
    view('automation_cleanup_process_info', capacity + 1),
    view('automation_cleanup_process_uptime_seconds', capacity + 1),
  ];
}

export function registerAutomationCleanupOtelMetrics(): void {
  if (otelMetricsRegistered) return;
  if (metrics.getMeterProvider().constructor.name === 'NoopMeterProvider') return;
  otelMetricsRegistered = true;
  const meter = metrics.getMeter('birthhub-automations-cleanup', '1.0.0');
  const attributes = { service_instance_id: otelServiceInstanceId };
  meter
    .createObservableGauge('automation_cleanup_process_info', {
      description:
        'Identidade do processo do cleanup de automações via OTLP (1 desde o registro pós-provider; escopa a guarda de restart às instâncias desta aplicação no alvo do collector).',
    })
    .addCallback((result) => {
      result.observe(1, attributes);
    });
  meter
    .createObservableGauge('automation_cleanup_process_uptime_seconds', {
      description:
        'Uptime do processo do cleanup de automações em segundos via OTLP (par da identidade service_instance_id na guarda de restart).',
    })
    .addCallback((result) => {
      result.observe(process.uptime(), attributes);
    });
  meter
    .createObservableGauge('automation_cleanup_purge_inventory_rows', {
      description:
        'Linhas do inventário de lineage/expurgo do cleanup de automações no último inventário por tenant, por tipo, via OTLP (mesmo retrato do gauge prom-client, com service_instance_id do processo).',
    })
    .addCallback((result) => {
      for (const [tenant, state] of otelPurgeInventoryTenants) {
        otelCollectedPurgeInventoryTenants.add(tenant);
        for (const [kind, value] of Object.entries(state.rows)) {
          result.observe(value, { ...attributes, tenant, kind });
        }
      }
      for (const [tenant, pruned] of prunedPurgeInventoryTenants) {
        if (!pruned.collectedBeforePrune) continue;
        for (const kind of PURGE_INVENTORY_ROW_KINDS) {
          result.observe(Number.NaN, { ...attributes, tenant, kind });
        }
      }
    });
  meter
    .createObservableGauge('automation_cleanup_purge_oldest_eligible_age_seconds', {
      description:
        'Idade em segundos do candidato a expurgo mais antigo do cleanup de automações por tenant via OTLP (0 quando não há candidato).',
    })
    .addCallback((result) => {
      for (const [tenant, state] of otelPurgeInventoryTenants) {
        otelCollectedPurgeInventoryTenants.add(tenant);
        result.observe(state.ageSeconds, { ...attributes, tenant });
      }
      for (const [tenant, pruned] of prunedPurgeInventoryTenants) {
        if (!pruned.collectedBeforePrune) continue;
        result.observe(Number.NaN, { ...attributes, tenant });
      }
    });
  meter
    .createObservableGauge('automation_cleanup_purge_inventory_last_timestamp_seconds', {
      description:
        'Epoch em segundos do último inventário de lineage/expurgo do cleanup de automações por tenant neste processo via OTLP (frescor para as regras ignorarem réplica velha).',
    })
    .addCallback((result) => {
      for (const [tenant, state] of otelPurgeInventoryTenants) {
        otelCollectedPurgeInventoryTenants.add(tenant);
        result.observe(state.lastTimestampSeconds, { ...attributes, tenant });
      }
      for (const [tenant, pruned] of prunedPurgeInventoryTenants) {
        if (!pruned.collectedBeforePrune) continue;
        result.observe(Number.NaN, { ...attributes, tenant });
      }
    });
  meter
    .createObservableGauge('automation_cleanup_purge_inventory_pruned_timestamp_seconds', {
      description:
        'Epoch em segundos da poda confirmada das séries do inventário do cleanup de automações por tenant neste processo via OTLP (tombstone: distingue tenant morto podado de série que sumiu sem poda).',
    })
    .addCallback((result) => {
      for (const [tenant, pruned] of prunedPurgeInventoryTenants) {
        if (!pruned.collectedBeforePrune) continue;
        result.observe(Math.floor(pruned.prunedAt / 1000), { ...attributes, tenant });
      }
    });
}

/** Compat: nome anterior do registro OTEL (só identidade+uptime). */
export function registerAutomationCleanupOtelProcessIdentity(): void {
  registerAutomationCleanupOtelMetrics();
}

const PURGE_INVENTORY_ROW_KINDS = [
  'eligible_descriptor',
  'eligible_marker',
  'blocked_pending',
  'not_yet_eligible',
  'unresolved_marker',
  'unreadable_marker',
  'scanned_descriptor',
  'scanned_marker',
  'truncated',
] as const;

/** Tenants com série publicada neste processo (para podar tenant morto). */
const recordedPurgeInventoryTenants = new Set<string>();

/**
 * Tombstones publicados neste processo: tenant -> epoch ms da poda e
 * se o tenant já tinha sido coletado ativo pelo OTEL antes da poda
 * (só então NaN/tombstone OTEL têm datapoint/carimbo para apagar ou
 * excluir; prom-client publica o tombstone sempre).
 */
const prunedPurgeInventoryTenants = new Map<
  string,
  { prunedAt: number; collectedBeforePrune: boolean }
>();

/**
 * Janela da regra por tenant (`last_over_time[3h]` sobre o carimbo):
 * tombstone mais velho que isso já cumpriu a exclusão — a última amostra
 * retida no Prometheus cobre a janela restante do carimbo.
 */
const PRUNED_TOMBSTONE_TTL_MS = 3 * 60 * 60 * 1000;

export function recordAutomationCleanupPurgeInventory(
  inventory: AutomationCleanupPurgeInventoryMetricsInput,
  now: number = Date.now(),
): void {
  const tenant = inventory.organizationId;
  const values: Record<(typeof PURGE_INVENTORY_ROW_KINDS)[number], number> = {
    eligible_descriptor: inventory.eligibleDescriptorIds.length,
    eligible_marker: inventory.eligibleMarkerIds.length,
    blocked_pending: inventory.blockedPending,
    not_yet_eligible: inventory.notYetEligible,
    unresolved_marker: inventory.unresolvedMarkerIds.length,
    unreadable_marker: inventory.unreadableMarkers,
    scanned_descriptor: inventory.scannedDescriptors,
    scanned_marker: inventory.scannedMarkers,
    truncated: inventory.truncated ? 1 : 0,
  };
  for (const kind of PURGE_INVENTORY_ROW_KINDS) {
    automationCleanupPurgeInventoryRows.set({ tenant, kind }, values[kind]);
  }
  const oldestEligibleAt = inventory.oldestEligibleAt
    ? Date.parse(inventory.oldestEligibleAt)
    : Number.NaN;
  const ageSeconds = Number.isNaN(oldestEligibleAt)
    ? 0
    : Math.max(0, (now - oldestEligibleAt) / 1000);
  automationCleanupPurgeInventoryAgeSeconds.set({ tenant }, ageSeconds);
  automationCleanupPurgeInventoryLastTimestampSeconds.set({ tenant }, Math.floor(now / 1000));
  otelPurgeInventoryTenants.set(tenant, {
    rows: { ...values },
    ageSeconds,
    lastTimestampSeconds: Math.floor(now / 1000),
  });
  // Tenant vivo inventariando: tombstone de poda antiga não pode excluir
  // um sumiço posterior da regra por tenant.
  automationCleanupPurgeInventoryPrunedTimestampSeconds.remove({ tenant });
  prunedPurgeInventoryTenants.delete(tenant);
  recordedPurgeInventoryTenants.add(tenant);
}

/**
 * Remove as séries de tenants que não estão mais na descoberta confirmada
 * da varredura. Só deve ser chamado com a lista completa e bem-sucedida de
 * organizações: descoberta que falhou não prova tenant morto e não poda.
 * Tenant vivo mantém a série mesmo com inventário throttled. Retorna
 * quantos tenants foram podados.
 */
export function pruneAutomationCleanupPurgeInventoryTenants(
  activeOrganizationIds: Iterable<string>,
  now: number = Date.now(),
): number {
  const active = new Set(activeOrganizationIds);
  // Expira tombstone velho a cada varredura confirmada (cadência de 1min
  // quando a trava é adquirida): sem isso, uma série por tenant morto
  // ficaria publicada até o restart do processo.
  for (const [tenant, pruned] of [...prunedPurgeInventoryTenants]) {
    if (now - pruned.prunedAt < PRUNED_TOMBSTONE_TTL_MS) continue;
    automationCleanupPurgeInventoryPrunedTimestampSeconds.remove({ tenant });
    prunedPurgeInventoryTenants.delete(tenant);
  }
  let pruned = 0;
  for (const tenant of [...recordedPurgeInventoryTenants]) {
    if (active.has(tenant)) continue;
    for (const kind of PURGE_INVENTORY_ROW_KINDS) {
      automationCleanupPurgeInventoryRows.remove({ tenant, kind });
    }
    automationCleanupPurgeInventoryAgeSeconds.remove({ tenant });
    automationCleanupPurgeInventoryLastTimestampSeconds.remove({ tenant });
    otelPurgeInventoryTenants.delete(tenant);
    // Tombstone da poda legítima (descoberta confirmada): sem ele, o
    // sumiço deste tenant com outros vivos é indistinguível de série
    // removida sem poda. Fica publicado até o tenant voltar a inventariar.
    automationCleanupPurgeInventoryPrunedTimestampSeconds.set({ tenant }, Math.floor(now / 1000));
    prunedPurgeInventoryTenants.set(tenant, {
      prunedAt: now,
      collectedBeforePrune: otelCollectedPurgeInventoryTenants.has(tenant),
    });
    recordedPurgeInventoryTenants.delete(tenant);
    pruned += 1;
  }
  return pruned;
}
