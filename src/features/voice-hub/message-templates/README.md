# Templates aprovados anti-PII (N44)

Núcleo puro (65 Lena, Squad 60; dono nominal 67 Teca): template de mensagem
só aprova sem PII literal (CPF/CNPJ/e-mail/telefone/cartão) e só com variáveis
da allowlist (`nome`, `empresa`, `cidade`, `data`, `horario`, `link`,
`agente`, `produto`). Aprovação é quatro-olhos (aprovador ≠ autor). Render só
de template aprovado, falha fechada em valor ausente/extra/com PII, link só
https, auditoria sem corpo nem valores.

Handoffs: persistência + tela do Voice Hub (65/30), envio por canal (56/66),
opt-out antes do envio (69 Eli), revisão da allowlist (67 Teca + 07 Íris LGPD).
