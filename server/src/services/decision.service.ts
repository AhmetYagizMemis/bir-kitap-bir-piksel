import { GoogleGenAI } from '@google/genai';
import {
  COMPONENT_CATALOG,
  componentSupportsColor,
  getComponentById,
} from '../config/componentsCatalog.ts';
import {
  ALLOWED_COLOR_IDS,
  APPROVED_COMPONENT_IDS,
  type AllowedColorId,
  type ComponentDefinition,
} from '../schemas/component.schema.ts';
import { DecisionModelOutputSchema } from '../schemas/decision.schema.ts';
import { AppError } from '../utils/errors.ts';
import { formatDecisionSelected, MESSAGES } from '../utils/messages.ts';

export interface DecisionProvider {
  decideRaw(intent: string): Promise<string>;
}

export interface DecisionResponse {
  matched: boolean;
  unsupported_request: boolean;
  confidence: number;
  color: AllowedColorId | null;
  component: Readonly<ComponentDefinition> | null;
  message: string;
}

const DECISION_JSON_SCHEMA = {
  type: 'object',
  properties: {
    matched_component_id: {
      type: 'string',
      enum: [...APPROVED_COMPONENT_IDS, 'NONE'],
      description: 'Exact component ID from the approved 24-item catalog, or NONE.',
    },
    confidence: {
      type: 'number',
      minimum: 0,
      maximum: 1,
      description: 'Match confidence score between 0.0 and 1.0.',
    },
    unsupported_request: {
      type: 'boolean',
      description:
        'True if the user asks for an unsupported feature (custom text, fonts, images, HTML/CSS/JS, custom price, etc.).',
    },
    color: {
      type: ['string', 'null'],
      enum: [...ALLOWED_COLOR_IDS, null],
      description:
        'Allowed color ID only if the matched component supports color; otherwise null.',
    },
  },
  required: ['matched_component_id', 'confidence', 'unsupported_request', 'color'],
  additionalProperties: false,
} as const;

function buildSystemInstruction(): string {
  const catalogLines = COMPONENT_CATALOG.components.map((c) => {
    const features = c.supported_features.length > 0 ? c.supported_features.join(',') : 'none';
    return `- id: "${c.id}" | name: "${c.name}" | donation: "${c.donation_item}" | features: [${features}]`;
  });

  const colorLines = COMPONENT_CATALOG.allowed_colors.map(
    (c) => `${c.id} (${c.label})`
  );

  return [
    'Sen "Bir Kitap, Bir Piksel" köy okulu bağış platformu için deterministik bir karar sınıflandırıcısısın.',
    'Görevin YALNIZCA kullanıcının niyetini aşağıdaki 24 onaylı bileşenden en uygun olanıyla eşleştirmektir.',
    '',
    'KESİN KURALLAR:',
    '1. Sadece geçerli JSON döndür. Asla serbest metin, açıklama, HTML, CSS, JavaScript veya SVG üretme.',
    '2. matched_component_id alanı YALNIZCA aşağıdaki 24 bileşen ID sinden biri veya "NONE" olabilir.',
    '3. Kullanıcı özel yazı yazdırma, font/italik/logo/fotoğraf ekleme, fiyat değiştirme, token ekleme veya sistemin desteklemediği bir özellik istiyorsa: matched_component_id="NONE", unsupported_request=true, color=null döndür.',
    '4. İstek hiçbir bileşenle eşleşmiyorsa: matched_component_id="NONE", unsupported_request=false, color=null döndür.',
    '5. color alanı YALNIZCA seçilen bileşen "color" özelliğini destekliyorsa izin verilen renklerden biri olabilir; aksi halde kesinlikle null olmalıdır.',
    `6. İzin verilen renkler: ${colorLines.join(', ')}.`,
    '',
    'ONAYLI 24 BİLEŞEN HAVUZU:',
    ...catalogLines,
  ].join('\n');
}

const SYSTEM_INSTRUCTION = buildSystemInstruction();

export class GeminiDecisionProvider implements DecisionProvider {
  private readonly apiKey: string;
  private readonly model: string;
  private readonly timeoutMs: number;
  private client: GoogleGenAI | null = null;

  constructor(apiKey: string, model: string, timeoutMs: number) {
    this.apiKey = apiKey;
    this.model = model;
    this.timeoutMs = timeoutMs;
  }

  private getClient(): GoogleGenAI {
    if (!this.apiKey || this.apiKey.trim().length === 0) {
      throw new Error('GEMINI_API_KEY is not configured');
    }
    if (!this.client) {
      this.client = new GoogleGenAI({ apiKey: this.apiKey });
    }
    return this.client;
  }

  public async decideRaw(intent: string): Promise<string> {
    const client = this.getClient();

    const interactionPromise = client.interactions.create({
      model: this.model,
      input: intent,
      system_instruction: SYSTEM_INSTRUCTION,
      store: false,
      generation_config: {
        temperature: 0,
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: DECISION_JSON_SCHEMA as unknown as Record<string, unknown>,
      },
    });

    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(new Error('Gemini decision request timed out'));
      }, this.timeoutMs);
    });

    try {
      const interaction = await Promise.race([interactionPromise, timeoutPromise]);
      const outputText = interaction.output_text;
      if (typeof outputText !== 'string' || outputText.trim().length === 0) {
        throw new Error('Empty output from Gemini Decision Model');
      }
      return outputText;
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  }
}

export class DecisionService {
  private readonly provider: DecisionProvider;

  constructor(provider: DecisionProvider) {
    this.provider = provider;
  }

  public async decide(intent: string): Promise<DecisionResponse> {
    let rawOutput: string;
    try {
      rawOutput = await this.provider.decideRaw(intent);
    } catch {
      throw new AppError(
        503,
        'DECISION_SERVICE_UNAVAILABLE',
        MESSAGES.DECISION_SERVICE_UNAVAILABLE
      );
    }

    // Strict JSON parsing — reject any free text, markdown fences, or non-JSON output
    const trimmed = rawOutput.trim();
    if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) {
      throw new AppError(502, 'DECISION_INVALID_OUTPUT', MESSAGES.DECISION_INVALID_OUTPUT);
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(trimmed);
    } catch {
      throw new AppError(502, 'DECISION_INVALID_OUTPUT', MESSAGES.DECISION_INVALID_OUTPUT);
    }

    // Second-layer strict Zod validation against approved IDs and exact schema
    const validated = DecisionModelOutputSchema.safeParse(parsedJson);
    if (!validated.success) {
      throw new AppError(502, 'DECISION_INVALID_OUTPUT', MESSAGES.DECISION_INVALID_OUTPUT);
    }

    const decision = validated.data;

    if (decision.unsupported_request) {
      return {
        matched: false,
        unsupported_request: true,
        confidence: decision.confidence,
        color: null,
        component: null,
        message: MESSAGES.DECISION_UNSUPPORTED,
      };
    }

    if (decision.matched_component_id === 'NONE') {
      return {
        matched: false,
        unsupported_request: false,
        confidence: decision.confidence,
        color: null,
        component: null,
        message: MESSAGES.DECISION_NOT_FOUND,
      };
    }

    // Authoritative lookup from frozen components.json (never trust model for prices/dimensions)
    const component = getComponentById(decision.matched_component_id);
    if (!component) {
      throw new AppError(502, 'DECISION_INVALID_OUTPUT', MESSAGES.DECISION_INVALID_OUTPUT);
    }

    // Color is ONLY accepted when the matched component supports 'color'
    const resolvedColor: AllowedColorId | null = componentSupportsColor(component.id)
      ? (decision.color ?? component.default_color)
      : null;

    return {
      matched: true,
      unsupported_request: false,
      confidence: decision.confidence,
      color: resolvedColor,
      component,
      message: formatDecisionSelected(component.name, decision.confidence, component.token_cost),
    };
  }
}
