import { test } from 'node:test';
import assert from 'node:assert/strict';
import { legalForCreate, legalForPatch } from './parts.js';

test('create: no legal fields → server suggestion, legalAuto true', () => {
  assert.deepEqual(legalForCreate({ name: 'Pô độ inox', category: 'exhaust' }), {
    legal_risk: 'high', legal_rule_key: 'exhaust', legal_auto: true,
  });
  assert.deepEqual(legalForCreate({ name: 'Bao tay', category: 'controls' }), {
    legal_risk: 'none', legal_rule_key: null, legal_auto: true,
  });
});

test('create: manual rule / risk → legalAuto false', () => {
  assert.deepEqual(legalForCreate({ name: 'Pô', category: 'exhaust', legalRuleKey: 'horn' }), {
    legal_risk: 'high', legal_rule_key: 'horn', legal_auto: false,
  });
  assert.deepEqual(legalForCreate({ name: 'Pô', category: 'exhaust', legalRisk: 'low' }), {
    legal_risk: 'low', legal_rule_key: null, legal_auto: false,
  });
  assert.deepEqual(legalForCreate({ name: 'Pô', category: 'exhaust', legalRuleKey: null }), {
    legal_risk: 'none', legal_rule_key: null, legal_auto: false,
  });
});

const auto = { name: 'Gương gù', category: 'controls', legal_risk: 'low' as const, legal_rule_key: 'lights', legal_auto: true };
const manual = { ...auto, legal_risk: 'high' as const, legal_rule_key: null, legal_auto: false };

test('patch: rename re-suggests only while legalAuto', () => {
  assert.deepEqual(legalForPatch(auto, { name: 'Pô Akrapovic', category: 'exhaust' }), {
    legal_risk: 'high', legal_rule_key: 'exhaust', legal_auto: true,
  });
  assert.equal(legalForPatch(manual, { name: 'Pô Akrapovic' }), null);
  assert.equal(legalForPatch(auto, { name: 'Gương gù' }), null); // unchanged name → no-op
  assert.equal(legalForPatch(auto, { }), null);
});

test('patch: manual override sets legalAuto false', () => {
  assert.deepEqual(legalForPatch(auto, { legalRuleKey: null, legalRisk: 'none' }), {
    legal_risk: 'none', legal_rule_key: null, legal_auto: false,
  });
  assert.deepEqual(legalForPatch(auto, { legalRisk: 'high' }), {
    legal_risk: 'high', legal_rule_key: 'lights', legal_auto: false,
  });
  assert.deepEqual(legalForPatch(auto, { legalRuleKey: 'plate' }), {
    legal_risk: 'high', legal_rule_key: 'plate', legal_auto: false,
  });
});

test('patch: legalAuto true re-suggests, false freezes', () => {
  assert.deepEqual(legalForPatch(manual, { legalAuto: true }), {
    legal_risk: 'low', legal_rule_key: 'lights', legal_auto: true,
  });
  assert.deepEqual(legalForPatch(auto, { legalAuto: false }), { legal_risk: 'low', legal_rule_key: 'lights', legal_auto: false });
});
