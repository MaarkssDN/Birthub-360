import { faker } from '@faker-js/faker';

function generateValidCnpj(): string {
  const base = Array.from({ length: 8 }, () => faker.number.int({ min: 0, max: 9 }));
  const digits = [...base, 0, 0, 0, 1];
  const calcDigit = (nums: number[], weights: number[]) => {
    const mod = nums.reduce((acc, n, i) => acc + n * weights[i], 0) % 11;
    return mod < 2 ? 0 : 11 - mod;
  };
  const d1 = calcDigit(digits, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = calcDigit([...digits, d1], [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return [...digits, d1, d2].join('');
}

export const CompanyFactory = {
  build: <T extends Record<string, unknown>>(overrides?: T) => ({
    legalName: faker.company.name(),
    tradeName: faker.company.name(),
    cnpj: generateValidCnpj(),
    segment: faker.commerce.department(),
    size: faker.helpers.arrayElement(['Pequena', 'Média', 'Grande']),
    employeeCount: faker.number.int({ min: 1, max: 1000 }),
    estimatedRevenue: faker.number.float({ min: 10000, max: 10000000 }),
    website: faker.internet.url(),
    linkedin: faker.internet.url(),
    emails: [faker.internet.email()],
    phones: [faker.phone.number()],
    status: 'Ativo',
    organizationId: 'test-org-id',
    ...overrides,
  }),
};

export const ContactFactory = {
  build: <T extends Record<string, unknown>>(overrides?: T) => {
    const hasCompany = overrides && ('company' in overrides || 'companyId' in overrides);
    return {
      name: faker.person.fullName(),
      email: faker.internet.email(),
      phone: faker.phone.number(),
      role: faker.person.jobTitle(),
      status: 'Ativo',
      organizationId: 'test-org-id',
      ...(hasCompany
        ? {}
        : {
            company: {
              create: CompanyFactory.build(),
            },
          }),
      ...overrides,
    };
  },
};

export const LeadFactory = {
  build: <T extends Record<string, unknown>>(overrides?: T) => ({
    status: 'Lead_Recebido',
    source: faker.helpers.arrayElement(['Inbound', 'Outbound', 'Referral']),
    temperature: faker.helpers.arrayElement(['Frio', 'Morno', 'Quente']),
    score: faker.number.int({ min: 0, max: 100 }),
    owner: faker.person.fullName(),
    organizationId: 'test-org-id',
    ...overrides,
  }),
};

export const ActivityFactory = {
  build: <T extends Record<string, unknown>>(overrides?: T) => {
    const hasLead = overrides && ('lead' in overrides || 'leadId' in overrides);
    return {
      type: faker.helpers.arrayElement([
        'Ligacao',
        'WhatsApp',
        'Email',
        'Reuniao',
        'Follow_up',
        'Visita',
        'Tarefa',
      ]),
      owner: faker.person.fullName(),
      date: faker.date.recent().toISOString(),
      status: 'Concluida',
      organizationId: 'test-org-id',
      ...(hasLead
        ? {}
        : {
            lead: {
              create: LeadFactory.build(),
            },
          }),
      ...overrides,
    };
  },
};

export const NoteFactory = {
  build: <T extends Record<string, unknown>>(overrides?: T) => {
    const hasLead = overrides && ('lead' in overrides || 'leadId' in overrides);
    return {
      content: faker.lorem.paragraph(),
      author: faker.person.fullName(),
      ...(hasLead
        ? {}
        : {
            lead: {
              create: LeadFactory.build(),
            },
          }),
      ...overrides,
    };
  },
};

export const TimelineEventFactory = {
  build: <T extends Record<string, unknown>>(overrides?: T) => {
    const hasLead = overrides && ('lead' in overrides || 'leadId' in overrides);
    return {
      type: 'creation',
      description: faker.lorem.sentence(),
      ...(hasLead
        ? {}
        : {
            lead: {
              create: LeadFactory.build(),
            },
          }),
      ...overrides,
    };
  },
};
