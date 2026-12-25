import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AppShell } from '../App';
import { AuthProvider } from '../hooks/useAuth';
import { CATALOG } from '../constants/catalog';
import { setAuthToken } from '../services/api';

function renderApp(initialPath = '/') {
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={[initialPath]}>
        <AppShell />
      </MemoryRouter>
    </AuthProvider>
  );
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Stage 5 — Frontend Editorial UI & Backend API Integration', () => {
  const defaultStats = {
    canvas_columns: 100,
    canvas_rows: 100,
    total_cells: 10000,
    occupied_cells: 5,
    occupancy_rate: 0.0005,
    occupancy_percentage: 0.05,
    total_placed_components: 2,
    total_tokens_used: 9,
    total_active_canvas_value: 9,
    total_donors: 2,
  };

  const defaultCanvas = {
    canvas: { columns: 100, rows: 100 },
    items: [
      {
        id: 1,
        component_id: 'pencil_set',
        component_name: 'Kalem & Silgi Seti',
        donation_item: '1 adet kurşun kalem ve silgi kırtasiye seti',
        token_cost: 2,
        user_id: 10,
        username: 'ayse_okur',
        x: 2,
        y: 2,
        width: 1,
        height: 1,
        color: 'green',
        badge: null,
        created_at: '2026-12-24T09:00:00.000Z',
        updated_at: '2026-12-24T09:00:00.000Z',
      },
    ],
  };

  beforeEach(() => {
    setAuthToken(null);
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders HomePage with editorial content, transparency note, and CTA to 100x100 canvas', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/auth/me')) return jsonResponse({ error: { code: 'AUTH_UNAUTHORIZED' } }, 401);
      if (url.endsWith('/api/stats')) return jsonResponse(defaultStats);
      return jsonResponse({});
    });

    renderApp('/');

    expect(
      screen.getByRole('heading', { name: /Her hücre bir dayanışma izi/i })
    ).toBeInTheDocument();
    expect(screen.getByText(/Nasıl Çalışır\?/i)).toBeInTheDocument();
    expect(screen.getByText(/Token Sistemi ve Şeffaflık/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /100x100 Tuvale Geç/i })).toHaveAttribute(
      'href',
      '/tuval'
    );
  });

  it('registers user, keeps JWT strictly in memory (zero localStorage), and loads 24-item catalog + 100x100 canvas', async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/auth/me')) return jsonResponse({ error: { code: 'AUTH_UNAUTHORIZED' } }, 401);
      if (url.endsWith('/api/stats')) return jsonResponse(defaultStats);
      if (url.endsWith('/api/canvas')) return jsonResponse(defaultCanvas);
      if (url.endsWith('/api/auth/register')) {
        return jsonResponse(
          {
            user: {
              id: 42,
              username: 'mehmet_okur',
              email: 'mehmet@example.com',
              token_balance: 10,
              created_at: '2026-12-24T10:00:00.000Z',
            },
            token: 'in-memory-jwt-token-xyz',
          },
          201
        );
      }
      return jsonResponse({});
    });

    renderApp('/kayit');

    await user.type(screen.getByLabelText('Kullanıcı Adı'), 'mehmet_okur');
    await user.type(screen.getByLabelText('E-posta'), 'mehmet@example.com');
    await user.type(screen.getByLabelText('Şifre'), 'StrongPassword123!');
    await user.click(screen.getByRole('button', { name: /Kayıt Ol ve 10 Token Al/i }));

    await waitFor(() => {
      expect(screen.getByTestId('canvas-grid')).toBeInTheDocument();
    });

    // JWT must NEVER be placed in localStorage
    expect(localStorage.length).toBe(0);
    expect(screen.getByTestId('header-token-balance')).toHaveTextContent('10 Token');

    // All 24 frozen components must be present in the catalog
    for (const comp of CATALOG.components) {
      expect(screen.getByTestId(`catalog-item-${comp.id}`)).toBeInTheDocument();
    }
  });

  it('matches component via /api/decide, selects it in catalog, and requires explicit confirmation before placing', async () => {
    const user = userEvent.setup();
    let placeCalled = false;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/api/auth/me')) return jsonResponse({ error: { code: 'AUTH_UNAUTHORIZED' } }, 401);
      if (url.endsWith('/api/stats')) return jsonResponse(defaultStats);
      if (url.endsWith('/api/canvas')) return jsonResponse(defaultCanvas);
      if (url.endsWith('/api/auth/login')) {
        return jsonResponse({
          user: {
            id: 42,
            username: 'mehmet_okur',
            email: 'mehmet@example.com',
            token_balance: 10,
            created_at: '2026-12-24T10:00:00.000Z',
          },
          token: 'jwt-token',
        });
      }
      if (url.endsWith('/api/decide')) {
        return jsonResponse({
          matched: true,
          unsupported_request: false,
          confidence: 0.95,
          color: 'green',
          component: CATALOG.components.find((c) => c.id === 'microscope'),
          message: 'Seçildi: Mikroskop / Fen Seti (%95 eşleşme) — 7 Token',
        });
      }
      if (url.endsWith('/api/canvas/place')) {
        placeCalled = true;
        const body = JSON.parse(String(init?.body));
        expect(body.confirmed).toBe(true);
        expect(body.component_id).toBe('microscope');
        return jsonResponse(
          {
            item: {
              id: 2,
              component_id: 'microscope',
              component_name: 'Mikroskop / Fen Seti',
              donation_item: 'Öğrenci mikroskobu ve temel fen gözlem seti',
              token_cost: 7,
              user_id: 42,
              username: 'mehmet_okur',
              x: body.x,
              y: body.y,
              width: 2,
              height: 2,
              color: 'green',
              badge: null,
              created_at: '2026-12-24T10:05:00.000Z',
              updated_at: '2026-12-24T10:05:00.000Z',
            },
            token_cost: 7,
            new_balance: 3,
          },
          201
        );
      }
      return jsonResponse({});
    });

    renderApp('/giris');
    await user.type(screen.getByLabelText('E-posta'), 'mehmet@example.com');
    await user.type(screen.getByLabelText('Şifre'), 'StrongPassword123!');
    await user.click(screen.getByRole('button', { name: 'Giriş Yap' }));

    await waitFor(() => expect(screen.getByTestId('canvas-grid')).toBeInTheDocument());

    await user.type(
      screen.getByLabelText('Bağış isteğiniz'),
      'Çocuklara yeşil mikroskop kazandırmak istiyorum'
    );
    await user.click(screen.getByRole('button', { name: 'Uygun Bileşeni Bul' }));

    await waitFor(() => {
      expect(screen.getByTestId('decision-result-box')).toHaveTextContent(
        'Seçildi: Mikroskop / Fen Seti (%95 eşleşme) — 7 Token'
      );
    });

    // Must NOT have placed automatically
    expect(placeCalled).toBe(false);
    expect(screen.getByTestId('catalog-item-microscope')).toHaveAttribute('aria-pressed', 'true');

    // Click empty cell on canvas grid (0,0) -> opens confirmation modal
    await user.click(screen.getByTestId('canvas-grid'));
    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });
    expect(placeCalled).toBe(false);

    // Explicit confirmation triggers /api/canvas/place
    await user.click(screen.getByTestId('confirm-canvas-action-btn'));
    await waitFor(() => {
      expect(placeCalled).toBe(true);
      expect(screen.getByTestId('header-token-balance')).toHaveTextContent('3 Token');
    });
  });

  it('calls /api/canvas/overwrite/preview when clicking an occupied item and confirms overwrite', async () => {
    const user = userEvent.setup();
    let overwriteConfirmed = false;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/api/auth/me')) return jsonResponse({ error: { code: 'AUTH_UNAUTHORIZED' } }, 401);
      if (url.endsWith('/api/stats')) return jsonResponse(defaultStats);
      if (url.endsWith('/api/canvas')) return jsonResponse(defaultCanvas);
      if (url.endsWith('/api/auth/login')) {
        return jsonResponse({
          user: {
            id: 42,
            username: 'mehmet_okur',
            email: 'mehmet@example.com',
            token_balance: 10,
            created_at: '2026-12-24T10:00:00.000Z',
          },
          token: 'jwt-token',
        });
      }
      if (url.endsWith('/api/canvas/overwrite/preview')) {
        return jsonResponse({
          can_overwrite: true,
          reason: null,
          new_component: CATALOG.components.find((c) => c.id === 'microscope'),
          overlapping_items: defaultCanvas.items,
          removed_total_cost: 2,
          net_token_cost: 5,
          user_balance: 10,
          sufficient_balance: true,
        });
      }
      if (url.endsWith('/api/canvas/overwrite')) {
        const body = JSON.parse(String(init?.body));
        expect(body.confirmed).toBe(true);
        overwriteConfirmed = true;
        return jsonResponse({
          item: {
            ...defaultCanvas.items[0],
            id: 9,
            component_id: 'microscope',
            component_name: 'Mikroskop / Fen Seti',
            token_cost: 7,
            width: 2,
            height: 2,
          },
          removed_items: defaultCanvas.items,
          removed_total_cost: 2,
          net_token_cost: 5,
          new_balance: 5,
        });
      }
      return jsonResponse({});
    });

    renderApp('/giris');
    await user.type(screen.getByLabelText('E-posta'), 'mehmet@example.com');
    await user.type(screen.getByLabelText('Şifre'), 'StrongPassword123!');
    await user.click(screen.getByRole('button', { name: 'Giriş Yap' }));
    await waitFor(() => expect(screen.getByTestId('canvas-grid')).toBeInTheDocument());

    await user.click(screen.getByTestId('catalog-item-microscope'));
    await user.click(screen.getByRole('button', { name: /Kalem & Silgi Seti, koordinat 2, 2/i }));

    await waitFor(() => {
      expect(screen.getByText(/Üzerine Yazma Onayı/i)).toBeInTheDocument();
      expect(screen.getByText(/5 Token/i, { selector: 'span' })).toBeInTheDocument();
    });

    await user.click(screen.getByTestId('confirm-canvas-action-btn'));
    await waitFor(() => {
      expect(overwriteConfirmed).toBe(true);
      expect(screen.getByTestId('header-token-balance')).toHaveTextContent('5 Token');
    });
  });

  it('creates Shopier token order, copies order_ref, and does not credit tokens while pending', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/auth/me')) return jsonResponse({ error: { code: 'AUTH_UNAUTHORIZED' } }, 401);
      if (url.endsWith('/api/stats')) return jsonResponse(defaultStats);
      if (url.endsWith('/api/canvas')) return jsonResponse(defaultCanvas);
      if (url.endsWith('/api/auth/login')) {
        return jsonResponse({
          user: {
            id: 42,
            username: 'mehmet_okur',
            email: 'mehmet@example.com',
            token_balance: 10,
            created_at: '2026-12-24T10:00:00.000Z',
          },
          token: 'jwt-token',
        });
      }
      if (url.endsWith('/api/payment/packages')) {
        return jsonResponse({
          packages: [
            { id: 10, tokens: 10, label: '+10 Token', available: true },
            { id: 25, tokens: 25, label: '+25 Token', available: true },
            { id: 50, tokens: 50, label: '+50 Token', available: false },
          ],
        });
      }
      if (url.endsWith('/api/payment/create-order')) {
        return jsonResponse(
          {
            order: {
              id: 77,
              user_id: 42,
              order_ref: 'BKBP-AABBCCDDEEFF0011',
              shopier_order_id: null,
              package_size: 25,
              amount: 0,
              status: 'pending',
              processed_at: null,
              created_at: '2026-12-24T10:10:00.000Z',
            },
            payment_url: 'https://www.shopier.com/ShowProductNew/products.php?id=100025',
            order_ref: 'BKBP-AABBCCDDEEFF0011',
            instructions: 'Ödeme sırasında Shopier sipariş notuna kodu ekleyin: BKBP-AABBCCDDEEFF0011',
          },
          201
        );
      }
      return jsonResponse({});
    });

    renderApp('/giris');
    await user.type(screen.getByLabelText('E-posta'), 'mehmet@example.com');
    await user.type(screen.getByLabelText('Şifre'), 'StrongPassword123!');
    await user.click(screen.getByRole('button', { name: 'Giriş Yap' }));
    await waitFor(() => expect(screen.getByTestId('canvas-grid')).toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: 'Token Yükle' }));
    await waitFor(() => expect(screen.getByTestId('select-package-25')).toBeInTheDocument());
    expect(screen.getByTestId('select-package-50')).toBeDisabled();

    await user.click(screen.getByTestId('select-package-25'));
    await waitFor(() => {
      expect(screen.getByTestId('order-ref-code')).toHaveTextContent('BKBP-AABBCCDDEEFF0011');
    });

    await user.click(screen.getByTestId('copy-order-ref-btn'));
    expect(writeText).toHaveBeenCalledWith('BKBP-AABBCCDDEEFF0011');
    expect(screen.getByTestId('order-status-label')).toHaveTextContent('Ödeme Bekleniyor');
    // Balance must remain 10 while payment is pending
    expect(screen.getByTestId('header-token-balance')).toHaveTextContent('10 Token');
  });

  it('displays user dashboard with balance, placed items, ledger, and order history', async () => {
    const user = userEvent.setup();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/auth/me')) return jsonResponse({ error: { code: 'AUTH_UNAUTHORIZED' } }, 401);
      if (url.endsWith('/api/stats')) return jsonResponse(defaultStats);
      if (url.endsWith('/api/canvas')) return jsonResponse(defaultCanvas);
      if (url.endsWith('/api/auth/login')) {
        return jsonResponse({
          user: {
            id: 10,
            username: 'ayse_okur',
            email: 'ayse@example.com',
            token_balance: 8,
            created_at: '2026-12-24T09:00:00.000Z',
          },
          token: 'jwt-token',
        });
      }
      if (url.endsWith('/api/tokens/balance')) {
        return jsonResponse({ balance: 8, ledger_sum: 8 });
      }
      if (url.includes('/api/tokens/ledger')) {
        return jsonResponse({
          items: [
            {
              id: 2,
              user_id: 10,
              amount: -2,
              transaction_type: 'placement',
              reference_id: 'canvas_item:1',
              description: 'Tuval yerleştirme: Kalem & Silgi Seti (2, 2)',
              created_at: '2026-12-24T09:05:00.000Z',
            },
            {
              id: 1,
              user_id: 10,
              amount: 10,
              transaction_type: 'signup_bonus',
              reference_id: 'signup:10',
              description: 'İlk kayıt hediye tokenı (10 Token)',
              created_at: '2026-12-24T09:00:00.000Z',
            },
          ],
          pagination: { page: 1, limit: 25, total: 2, total_pages: 1 },
        });
      }
      if (url.endsWith('/api/payment/orders')) {
        return jsonResponse({
          orders: [
            {
              id: 5,
              user_id: 10,
              order_ref: 'BKBP-1122334455667788',
              shopier_order_id: null,
              package_size: 10,
              amount: 0,
              status: 'pending',
              processed_at: null,
              created_at: '2026-12-24T09:10:00.000Z',
            },
          ],
        });
      }
      return jsonResponse({});
    });

    renderApp('/giris');
    await user.type(screen.getByLabelText('E-posta'), 'ayse@example.com');
    await user.type(screen.getByLabelText('Şifre'), 'StrongPassword123!');
    await user.click(screen.getByRole('button', { name: 'Giriş Yap' }));
    await waitFor(() => expect(screen.getByTestId('canvas-grid')).toBeInTheDocument());

    await user.click(screen.getByRole('link', { name: 'Panelim' }));

    await waitFor(() => {
      expect(screen.getByText('Defter toplamı: 8 Token')).toBeInTheDocument();
      expect(screen.getByText('Kalem & Silgi Seti')).toBeInTheDocument();
      expect(screen.getByText('BKBP-1122334455667788')).toBeInTheDocument();
      expect(screen.getByText(/Tuval yerleştirme: Kalem & Silgi Seti/i)).toBeInTheDocument();
    });
  });
});
