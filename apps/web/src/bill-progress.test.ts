import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { billProgress } from './bill-progress.js';

describe('billProgress', () => {
  it('marca el primer trámite sin avanzar por un segundo informe', () => {
    const progress = billProgress(
      'Primer trámite constitucional (C.Diputados) · Segundo informe de comisión de Obras Públicas, Transportes y Telecomunicaciones',
    );
    assert.equal(progress.index, 1);
    assert.equal(progress.outcome, 'active');
    assert.equal(progress.label, 'Primer trámite');
  });

  it('reconoce segundo y tercer trámite', () => {
    assert.equal(billProgress('Segundo trámite constitucional').index, 2);
    assert.equal(
      billProgress('Tercer trámite constitucional (C.Diputados) · Discusión única').index,
      3,
    );
    assert.equal(
      billProgress('La Cámara aprobó las modificaciones del Senado en tercer trámite').index,
      3,
    );
  });

  it('deja el ingreso en el primer hito', () => {
    assert.equal(
      billProgress(
        'Ingresado y remitido a comisión. Sin votación nominal sobre el proyecto en el registro de la Cámara.',
      ).index,
      0,
    );
    assert.equal(billProgress('Ingreso registrado').label, 'Ingreso');
  });

  it('trata la promulgación pendiente como último hito todavía abierto', () => {
    const progress = billProgress('A la espera de su promulgación');
    assert.equal(progress.index, 4);
    assert.equal(progress.outcome, 'active');
    assert.equal(progress.label, 'A la espera de convertirse en ley');
  });

  it('enciende todos los hitos cuando ya es ley', () => {
    const progress = billProgress('Publicado en el Diario Oficial');
    assert.equal(progress.index, 4);
    assert.equal(progress.outcome, 'law');
    assert.equal(progress.label, 'Ley');
    assert.equal(billProgress('Promulgado').outcome, 'law');
  });

  it('ubica comisión mixta, veto y Tribunal Constitucional en el cierre', () => {
    assert.equal(billProgress('Trámite de comisión mixta').index, 3);
    assert.equal(billProgress('Discusión veto en Cámara de Origen').index, 3);
    assert.equal(billProgress('Trámite en Tribunal Constitucional').index, 3);
  });

  it('marca un proyecto archivado en el trámite donde se detuvo', () => {
    const progress = billProgress('Archivado en segundo trámite constitucional');
    assert.equal(progress.index, 2);
    assert.equal(progress.outcome, 'archived');
    assert.equal(progress.label, 'Archivado');
    assert.equal(billProgress('Retirado').outcome, 'withdrawn');
    assert.equal(billProgress('Rechazado en su totalidad').outcome, 'rejected');
  });

  it('no trata un informe rechazado dentro del trámite como proyecto caído', () => {
    const progress = billProgress(
      'Artículo único aprobado en particular en la Cámara, en primer trámite',
    );
    assert.equal(progress.index, 1);
    assert.equal(progress.outcome, 'active');
  });
});
