import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { audioRecordingService } from '../audioRecording.service.js';
import { FieldMeetingRecorder } from '../components/FieldMeetingRecorder.js';

describe('FieldMeetingRecorder: prompt educacional e rota real', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('primeiro toque explica o uso do microfone sem pedir permissão ao SO', async () => {
    vi.spyOn(audioRecordingService, 'hasPermission').mockResolvedValue(false);
    const requestPermission = vi
      .spyOn(audioRecordingService, 'requestPermission')
      .mockResolvedValue(true);
    const startRecording = vi
      .spyOn(audioRecordingService, 'startRecording')
      .mockResolvedValue(undefined);

    render(<FieldMeetingRecorder initialLeadId="lead-1" />);
    fireEvent.change(screen.getByLabelText(/Quem consentiu/), { target: { value: 'Maria Silva' } });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByTitle('Iniciar Gravação'));

    await waitFor(() =>
      expect(screen.getByText(/utiliza o microfone exclusivamente/)).toBeTruthy(),
    );
    expect(requestPermission).not.toHaveBeenCalled();
    expect(startRecording).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTitle('Iniciar Gravação'));
    await waitFor(() => expect(startRecording).toHaveBeenCalledTimes(1));
    expect(requestPermission).toHaveBeenCalledTimes(1);
    expect(startRecording).toHaveBeenCalledWith(
      expect.objectContaining({ consentGranted: true, consentMethod: 'FIELD_VERBAL_CONSENT' }),
    );
  });

  it('permissão negada após explicação não inicia gravação', async () => {
    vi.spyOn(audioRecordingService, 'hasPermission').mockResolvedValue(false);
    vi.spyOn(audioRecordingService, 'requestPermission').mockResolvedValue(false);
    const startRecording = vi
      .spyOn(audioRecordingService, 'startRecording')
      .mockResolvedValue(undefined);

    render(<FieldMeetingRecorder initialLeadId="lead-1" />);
    fireEvent.change(screen.getByLabelText(/Quem consentiu/), { target: { value: 'Maria Silva' } });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByTitle('Iniciar Gravação'));
    await waitFor(() =>
      expect(screen.getByText(/utiliza o microfone exclusivamente/)).toBeTruthy(),
    );
    fireEvent.click(screen.getByTitle('Iniciar Gravação'));

    await waitFor(() => expect(screen.getByText(/Permissão de microfone negada/)).toBeTruthy());
    expect(startRecording).not.toHaveBeenCalled();
  });

  it('desmontar com gravação ativa cancela e fecha o microfone', async () => {
    vi.spyOn(audioRecordingService, 'hasPermission').mockResolvedValue(true);
    vi.spyOn(audioRecordingService, 'requestPermission').mockResolvedValue(true);
    vi.spyOn(audioRecordingService, 'startRecording').mockResolvedValue(undefined);
    const cancel = vi.spyOn(audioRecordingService, 'cancelRecording').mockImplementation(() => {});
    // Simula o serviço notificando estado 'recording' após o start.
    let listener: ((state: string) => void) | null = null;
    vi.spyOn(audioRecordingService, 'onStateChange').mockImplementation((cb: any) => {
      listener = cb;
      return () => {};
    });

    const { unmount } = render(<FieldMeetingRecorder initialLeadId="lead-1" />);
    fireEvent.change(screen.getByLabelText(/Quem consentiu/), { target: { value: 'Maria Silva' } });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByTitle('Iniciar Gravação'));
    await waitFor(() => expect(listener).not.toBeNull());
    act(() => listener!('recording'));
    unmount();
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('descartar durante a gravação cancela e limpa o consentimento', async () => {
    vi.spyOn(audioRecordingService, 'hasPermission').mockResolvedValue(true);
    vi.spyOn(audioRecordingService, 'requestPermission').mockResolvedValue(true);
    vi.spyOn(audioRecordingService, 'startRecording').mockResolvedValue(undefined);
    const cancel = vi.spyOn(audioRecordingService, 'cancelRecording').mockImplementation(() => {});
    let listener: ((state: string) => void) | null = null;
    vi.spyOn(audioRecordingService, 'onStateChange').mockImplementation((cb: any) => {
      listener = cb;
      return () => {};
    });
    render(<FieldMeetingRecorder initialLeadId="lead-1" />);
    fireEvent.change(screen.getByLabelText(/Quem consentiu/), { target: { value: 'Maria Silva' } });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByTitle('Iniciar Gravação'));
    await waitFor(() => expect(listener).not.toBeNull());
    act(() => listener!('recording'));
    fireEvent.click(screen.getByText('Descartar gravação'));
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Gravação descartada/)).toBeTruthy();
    expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(false);
  });

  it('toque duplo em gravar inicia uma única gravação', async () => {
    vi.spyOn(audioRecordingService, 'hasPermission').mockResolvedValue(true);
    vi.spyOn(audioRecordingService, 'requestPermission').mockResolvedValue(true);
    let resolveStart: () => void = () => {};
    const start = vi.spyOn(audioRecordingService, 'startRecording').mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveStart = resolve;
        }),
    );
    render(<FieldMeetingRecorder initialLeadId="lead-1" />);
    fireEvent.change(screen.getByLabelText(/Quem consentiu/), { target: { value: 'Maria Silva' } });
    fireEvent.click(screen.getByRole('checkbox'));
    const button = screen.getByTitle('Iniciar Gravação');
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
    resolveStart();
  });

  it('rota /app/field-meeting monta a página com gate de papel do Copiloto', () => {
    const layout = readFileSync(
      path.join(process.cwd(), 'src/components/layout/AppLayout.tsx'),
      'utf-8',
    );
    expect(layout).toContain('path="field-meeting"');
    expect(layout).toContain('FieldMeetingPage');
    expect(layout).toContain('COPILOTO_IA_ROLES');
  });
});
