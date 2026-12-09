import traverse from '../../lib/traverse.js';
import traverseSteps from '../../lib/traverse-steps.js';

import {
  expect,
  readModdle
} from '../helper.mjs';

import { stubCJS } from '../helper.mjs';

const {
  __dirname
} = stubCJS(import.meta.url);


describe('traverse-steps', function() {

  [
    'diagram.bpmn',
    'process-diagram.bpmn'
  ].forEach(function(fixture) {

    describe(fixture, function() {

      let root;

      beforeEach(async function() {
        ({ root } = await readModdle(__dirname + '/' + fixture));
      });


      it('should visit like traverse (enter)', function() {

        // given
        const expected = visit(traverse, root, [ 'enter' ]);

        // when
        const nodes = visit(run, root, [ 'enter' ]);

        // then
        expect(nodes).to.eql(expected);
      });


      it('should visit like traverse (leave)', function() {

        // given
        const expected = visit(traverse, root, [ 'leave' ]);

        // when
        const nodes = visit(run, root, [ 'leave' ]);

        // then
        expect(nodes).to.eql(expected);
      });


      it('should visit like traverse (enter and leave)', function() {

        // given
        const expected = visit(traverse, root, [ 'enter', 'leave' ]);

        // when
        const nodes = visit(run, root, [ 'enter', 'leave' ]);

        // then
        expect(nodes).to.eql(expected);
      });


      it('should skip sub tree like traverse', function() {

        // given
        const skipProcess = (node) => !node.$instanceOf('bpmn:Process');

        const expected = visit(traverse, root, [ 'enter', 'leave' ], skipProcess);

        // when
        const nodes = visit(run, root, [ 'enter', 'leave' ], skipProcess);

        // then
        expect(nodes).to.eql(expected);
      });

    });

  });


  it('should pause after each visitor call', async function() {

    // given
    const { root } = await readModdle(__dirname + '/process-diagram.bpmn');

    const nodes = [];

    const steps = traverseSteps(root, {
      enter: (node) => { nodes.push(node); },
      leave: (node) => { nodes.push(node); }
    });

    // when
    const pauses = [];

    while (!steps.next().done) {
      pauses.push(nodes.length);
    }

    // then
    expect(pauses).to.eql(nodes.map((_, index) => index + 1));
  });

});


// helpers //////////

function run(root, options) {
  const steps = traverseSteps(root, options);

  let done = false;

  while (!done) {
    ({ done } = steps.next());
  }
}

function visit(traverseFn, root, hooks, enterResult = () => undefined) {

  const nodes = [];

  const label = (node, hook) => node.$type + (node.id ? '#' + node.id : '') + ' - ' + hook;

  const options = {};

  if (hooks.includes('enter')) {
    options.enter = (node) => {
      nodes.push(label(node, 'enter'));

      return enterResult(node);
    };
  }

  if (hooks.includes('leave')) {
    options.leave = (node) => {
      nodes.push(label(node, 'leave'));
    };
  }

  traverseFn(root, options);

  return nodes;
}
