import test from 'node:test';
import assert from 'node:assert/strict';
import {fillOptionalServiceAreaNotice} from '../../src/lib/messageTemplates/serviceArea.ts';
test('removes the known optional placeholder when no expansion area exists',()=>{
 assert.equal(fillOptionalServiceAreaNotice('Hello.\n\n{{future_service_areas_sentence}}Contact us.',''),'Hello.\n\nContact us.');
});
test('fills older saved wording while preserving unknown required fields',()=>{
 assert.equal(fillOptionalServiceAreaNotice('{{client_name}}: {{ future_service_areas_sentence }}','Coming to Gauteng. '),'{{client_name}}: Coming to Gauteng. ');
});
test('does not duplicate a notice already rendered by the template resolver',()=>{
 assert.equal(fillOptionalServiceAreaNotice('Coming to Gauteng. Contact us.','Coming to Gauteng. '),'Coming to Gauteng. Contact us.');
});
