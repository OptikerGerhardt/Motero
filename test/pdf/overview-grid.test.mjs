import test from 'node:test';
import assert from 'node:assert/strict';
import { overviewLevels } from '../../src/pdf/overview-grid.mjs';

test('PDF overview levels always fit complete sheets and add visible pages', () => {
    for (const [w,h] of [[393,830],[820,390],[800,1000]]) {
        for (const [pw,ph] of [[612,792],[842,595],[842,1190]]) {
            for (const count of [1,2,3,7,90]) {
                let previous = 1, scale = Infinity;
                for (const level of overviewLevels(w,h,pw,ph,count)) {
                    assert.ok(12 + level.columns * level.x <= w + .001);
                    assert.ok(12 + level.rows * level.y <= h + .001);
                    assert.equal(level.x, Math.ceil(pw * level.scale - 1e-7) + 4);
                    assert.equal(level.y, Math.ceil(ph * level.scale - 1e-7) + 5);
                    assert.ok(level.pages > previous && level.pages <= count);
                    assert.ok(level.scale < scale);
                    previous = level.pages;
                    scale = level.scale;
                }
                if (count > 1) assert.ok(previous > 1);
            }
        }
    }
    const [wide] = overviewLevels(900,480,600,800,30);
    assert.ok(wide.columns > wide.rows);
});
