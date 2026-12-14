import 'fake-indexeddb/auto';
import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AboutModal from '../src/components/AboutModal.vue';
import CountModal from '../src/components/CountModal.vue';
import { createAppRouter } from '../src/router';
import { useAuthStore } from '../src/stores/authStore';
import { useOpnameStore } from '../src/stores/opnameStore';
import { useWplStore } from '../src/stores/wplStore';
import OpnameListView from '../src/views/OpnameListView.vue';
import WplFormView from '../src/views/WplFormView.vue';

describe('Vue Components, XSS Escaping, Calculator, Memory Cleanup & PKL About', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders XSS payloads as plain text in OpnameListView and CountModal without executing HTML/scripts (S4)', async () => {
    const auth = useAuthStore();
    auth.initialized = true;
    auth.user = {
      id: 1,
      username: 'gudang1',
      displayName: 'Budi',
      role: 'gudang',
      allowOpname: true,
      allowWpl: false,
      isSharedKiosk: false,
      active: true,
      createdAt: '',
      updatedAt: ''
    };

    const opnameStore = useOpnameStore();
    opnameStore.items = [
      {
        rowIndex: 6,
        no: 1,
        id: '00042',
        key: '00042',
        lokasi: 'R-A2',
        kodeMaterial: '-',
        spesification: '<img src=x onerror=alert(1)> MCB',
        status: 'good',
        statusLabel: 'Tersedia',
        qty: 12,
        uom: 'Pcs',
        description: '<script>window.__xss=1</script>',
        latestUpdate: '2026-12-14 09:00:00',
        by: 'Budi',
        foto: ''
      }
    ];

    const router = createAppRouter(true);
    await router.push('/opname');
    await router.isReady();

    const wrapper = mount(OpnameListView, {
      global: {
        plugins: [router]
      }
    });

    expect(wrapper.findAll('script')).toHaveLength(0);
    expect(wrapper.findAll('img')).toHaveLength(0);
    expect(wrapper.text()).toContain('<img src=x onerror=alert(1)> MCB');
    expect(wrapper.text()).toContain('<script>window.__xss=1</script>');
  });

  it('wires working retry button in OpnameListView (U8)', async () => {
    const auth = useAuthStore();
    auth.initialized = true;
    auth.user = {
      id: 1,
      username: 'viewer1',
      displayName: 'Viewer',
      role: 'viewer',
      allowOpname: true,
      allowWpl: false,
      isSharedKiosk: false,
      active: true,
      createdAt: '',
      updatedAt: ''
    };

    const opnameStore = useOpnameStore();
    const loadSpy = vi.spyOn(opnameStore, 'loadItems').mockResolvedValue(false);
    opnameStore.error = 'Koneksi timeout';

    const router = createAppRouter(true);
    await router.push('/opname');
    await router.isReady();

    const wrapper = mount(OpnameListView, {
      global: { plugins: [router] }
    });

    const retryBtn = wrapper.findAll('button').find((b) => b.text().includes('Coba Lagi'));
    expect(retryBtn).toBeTruthy();
    await retryBtn!.trigger('click');
    expect(loadSpy).toHaveBeenCalled();
  });

  it('updates live preview in CountModal and revokes ObjectURL on unmount (U9)', async () => {
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-preview-1');

    const wrapper = mount(CountModal, {
      props: {
        item: {
          rowIndex: 6,
          no: 1,
          id: '00042',
          key: '00042',
          lokasi: 'R-A2',
          kodeMaterial: '-',
          spesification: 'MCB ABB C6',
          status: 'good',
          statusLabel: 'Tersedia',
          qty: 5,
          uom: 'Pcs',
          description: '',
          latestUpdate: '',
          by: 'Budi',
          foto: ''
        }
      }
    });

    const qtyInput = wrapper.find('#qty-amount');
    await qtyInput.setValue('3');
    expect(wrapper.text()).toContain('8 Pcs');

    const removeTab = wrapper.findAll('button').find((b) => b.text().includes('- Keluar'));
    await removeTab!.trigger('click');
    await qtyInput.setValue('20');
    expect(wrapper.text()).toContain('0 Pcs');
    expect(wrapper.text()).toContain('dibatasi ke 0');

    // Trigger file input change -> creates blob URL -> unmount must revoke it
    const fileInput = wrapper.find('#move-photo');
    const mockFile = new File(['dummy'], 'test.jpg', { type: 'image/jpeg' });
    Object.defineProperty(fileInput.element, 'files', {
      value: [mockFile],
      configurable: true
    });
    await fileInput.trigger('change');
    wrapper.unmount();

    expect(revokeSpy).toHaveBeenCalledWith('blob:mock-preview-1');
  });

  it('auto-calculates progress % from Master Target volume in WplFormView', async () => {
    const auth = useAuthStore();
    auth.initialized = true;
    auth.user = {
      id: 2,
      username: 'tek1',
      displayName: 'Teknisi',
      role: 'teknisi',
      allowOpname: false,
      allowWpl: true,
      isSharedKiosk: false,
      active: true,
      createdAt: '',
      updatedAt: ''
    };

    const wplStore = useWplStore();
    vi.spyOn(wplStore, 'loadBootstrap').mockResolvedValue(true);
    vi.spyOn(wplStore, 'loadMaster').mockResolvedValue(true);
    vi.spyOn(wplStore, 'loadOpenJobs').mockResolvedValue(true);
    wplStore.masterPoints = [
      {
        id: 'GSG-ELE-001',
        gedung: 'G.GSG',
        sub: 'Elektrikal',
        titik: 'Panel MDP',
        label: 'G.GSG | Elektrikal | Panel MDP',
        target: 4,
        satuan: 'unit',
        aktif: true
      }
    ];

    const router = createAppRouter(true);
    await router.push('/wpl/lapor');
    await router.isReady();

    const wrapper = mount(WplFormView, {
      global: { plugins: [router] }
    });

    await wrapper.find('#wpl-lokasi').setValue('GSG-ELE-001');
    const volInput = wrapper.find('#wpl-vol-done');
    expect(volInput.exists()).toBe(true);

    await volInput.setValue('3');
    const progresEl = wrapper.find('#wpl-progres').element as HTMLInputElement;
    expect(progresEl.value).toBe('75');
    expect(wrapper.text()).toContain('75% (3/4)');
  });

  it('displays PKL attribution inside AboutModal', () => {
    const wrapper = mount(AboutModal);
    expect(wrapper.text()).toContain('Setyo Guntur Samudro');
    expect(wrapper.text()).toContain('SMK Negeri 1 Madiun');
    expect(wrapper.text()).toContain('T.I.T.L');
    expect(wrapper.text()).toContain('2026');
  });
});
