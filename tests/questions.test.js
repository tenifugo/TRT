import test from 'node:test';
import assert from 'node:assert/strict';
import {
  slugify,
  hashId,
  parseQuestion,
  extractQuestionArray,
  buildStatusMap,
  filterQuestions,
  normalizeTipo,
  letterAt,
  shuffle,
} from '../js/questions.js';

test('slugify remove acentos e caracteres especiais', () => {
  assert.equal(slugify('Língua Portuguesa'), 'lingua-portuguesa');
  assert.equal(slugify('Arquitetura, Microsserviços e PDPJ-Br'), 'arquitetura-microsservicos-e-pdpj-br');
  assert.equal(slugify('  Business Intelligence & IA! '), 'business-intelligence-ia');
});

test('hashId é determinístico e gera prefixo q-', () => {
  assert.equal(hashId('abc'), hashId('abc'));
  assert.notEqual(hashId('abc'), hashId('abd'));
  assert.match(hashId('qualquer texto'), /^q-[0-9a-f]{8}$/);
});

test('letterAt e normalizeTipo', () => {
  assert.equal(letterAt(0), 'A');
  assert.equal(letterAt(4), 'E');
  assert.equal(normalizeTipo('mc'), 'MC');
  assert.equal(normalizeTipo('Certo ou Errado'), 'CE');
  assert.equal(normalizeTipo('C/E'), 'CE');
  assert.equal(normalizeTipo('invalido'), null);
});

test('parseQuestion valida MC com array, objeto de alternativas e gabarito minúsculo', () => {
  const q1 = parseQuestion({
    materia: 'Java',
    assunto: 'Sintaxe',
    tipo: 'MC',
    enunciado: 'Qual palavra-chave cria herança em Java?',
    alternativas: ['implements', 'extends', 'class', 'super', 'this'],
    gabarito: 'b',
    comentario: 'extends',
  });
  assert.equal(q1.gabarito, 'B');
  assert.equal(q1.tipo, 'MC');
  assert.equal(q1.alternativas.length, 5);
  assert.ok(q1.id.startsWith('q-'));
  assert.equal(q1.source, 'repo');

  const q2 = parseQuestion({
    materia: 'Java',
    enunciado: 'Outra questão com objeto',
    alternativas: { A: 'a1', B: 'b2', C: 'c3', D: 'd4' },
    gabarito: 'D',
  });
  assert.deepEqual(q2.alternativas, ['a1', 'b2', 'c3', 'd4']);
  assert.equal(q2.gabarito, 'D');
});

test('parseQuestion normaliza Certo/Errado em todos os formatos aceitos', () => {
  for (const [entrada, esperado] of [
    ['C', 'C'],
    ['certo', 'C'],
    [true, 'C'],
    ['E', 'E'],
    ['Errado', 'E'],
    [false, 'E'],
  ]) {
    const q = parseQuestion({ materia: 'CF', enunciado: 'Afirmação X', tipo: 'CE', gabarito: entrada });
    assert.equal(q.gabarito, esperado, `gabarito ${entrada} deveria virar ${esperado}`);
    assert.deepEqual(q.alternativas, []);
  }
});

test('parseQuestion rejeita entradas inválidas com mensagem clara', () => {
  assert.throws(() => parseQuestion({ tipo: 'CE', gabarito: 'C' }), /enunciado/);
  assert.throws(() => parseQuestion({ enunciado: 'x', tipo: 'CE', gabarito: 'C' }), /materia/);
  assert.throws(
    () => parseQuestion({ materia: 'X', enunciado: 'y', tipo: 'MC', alternativas: ['a', 'b'], gabarito: 'E' }),
    /gabarito/
  );
  assert.throws(
    () => parseQuestion({ materia: 'X', enunciado: 'y', tipo: 'MC', alternativas: ['a'], gabarito: 'A' }),
    /alternativas/
  );
  assert.throws(() => parseQuestion({ materia: 'X', enunciado: 'y', tipo: 'CE', gabarito: 'A' }), /Certo|gabarito/i);
});

test('extractQuestionArray aceita array, {questoes: []} e objeto único', () => {
  assert.equal(extractQuestionArray([1, 2]).length, 2);
  assert.equal(extractQuestionArray({ questoes: [{ a: 1 }] }).length, 1);
  assert.equal(extractQuestionArray({ enunciado: 'única', materia: 'X' }).length, 1);
  assert.throws(() => extractQuestionArray({ foo: 'bar' }));
});

test('buildStatusMap usa a tentativa mais recente para situacao (unanswered/wrong/correct)', () => {
  const qs = [
    { id: 'q1', materia: 'A', assunto: 'A1', banca: 'FUMARC', ano: '2022', tipo: 'MC', enunciado: 'Enunciado crase', alternativas: ['a', 'b'], gabarito: 'A', comentario: '', exemplo: false, source: 'repo' },
    { id: 'q2', materia: 'A', assunto: 'A2', banca: 'FCC', ano: '2024', tipo: 'CE', enunciado: 'Acordo ortografico', alternativas: [], gabarito: 'C', comentario: '', exemplo: true, source: 'repo' },
    { id: 'q3', materia: 'B', assunto: 'B1', banca: 'FUMARC', ano: '2022', tipo: 'MC', enunciado: 'Outra', alternativas: ['a', 'b'], gabarito: 'A', comentario: '', exemplo: false, source: 'repo' },
  ];
  const evs = [
    { question_id: 'q1', selected: 'A', correct: true, answered_at: '2026-12-20T10:00:00.000Z' },
    { question_id: 'q1', selected: 'B', correct: false, answered_at: '2026-12-22T10:00:00.000Z' },
    { question_id: 'q2', selected: 'E', correct: false, answered_at: '2026-12-21T10:00:00.000Z' },
  ];
  const status = buildStatusMap(evs);
  assert.equal(status.get('q1').correct, false);
  assert.equal(status.get('q1').attempts, 2);

  assert.deepEqual(filterQuestions(qs, { situacao: 'unanswered' }, status).map((q) => q.id), ['q3']);
  assert.deepEqual(filterQuestions(qs, { situacao: 'wrong' }, status).map((q) => q.id), ['q1', 'q2']);
  assert.deepEqual(filterQuestions(qs, { ocultarExemplo: true, situacao: 'wrong' }, status).map((q) => q.id), ['q1']);
});

test('filterQuestions aplica escopoObj (matéria inteira ou lista de assuntos) e busca sem acento', () => {
  const qs = [
    { id: '1', materia: 'Redes', assunto: 'TCP/IP', banca: 'FUMARC', ano: '2022', tipo: 'MC', enunciado: 'Porta padrão HTTPS', alternativas: ['80', '443'], gabarito: 'B', comentario: '', exemplo: false, source: 'repo' },
    { id: '2', materia: 'Redes', assunto: 'DNS', banca: 'FUMARC', ano: '2022', tipo: 'MC', enunciado: 'Resolução de nomes', alternativas: ['DNS', 'FTP'], gabarito: 'A', comentario: '', exemplo: false, source: 'repo' },
    { id: '3', materia: 'Segurança', assunto: 'Criptografia', banca: 'FUMARC', ano: '2022', tipo: 'CE', enunciado: 'Chave assimétrica pública', alternativas: [], gabarito: 'C', comentario: '', exemplo: false, source: 'repo' },
  ];

  assert.equal(filterQuestions(qs, { escopoObj: { Redes: null } }).length, 2);
  assert.deepEqual(filterQuestions(qs, { escopoObj: { Redes: ['DNS'] } }).map((q) => q.id), ['2']);
  assert.equal(filterQuestions(qs, { escopoObj: {} }).length, 3);
  assert.deepEqual(filterQuestions(qs, { busca: 'criptografia' }).map((q) => q.id), ['3']);
  assert.deepEqual(filterQuestions(qs, { busca: 'seguranca assimétrica' }).map((q) => q.id), ['3']);
  assert.deepEqual(filterQuestions(qs, { banca: 'fumarc', ano: '2022', tipo: 'CE' }).map((q) => q.id), ['3']);
});

test('shuffle mantém todos os elementos sem alterar o original', () => {
  const orig = [1, 2, 3, 4, 5];
  const out = shuffle(orig, () => 0.42);
  assert.equal(orig.length, 5);
  assert.equal(out.length, 5);
  assert.deepEqual([...out].sort(), [1, 2, 3, 4, 5]);
});
