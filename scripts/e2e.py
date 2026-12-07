import asyncio, json, sys
from playwright.async_api import async_playwright
LANG = sys.argv[1] if len(sys.argv) > 1 else 'en'
SHOT = f'/tmp/e2e_{LANG}_'
SCREEN = """(id) => { const a = window.labApp; const it = a.equipment.items.find(i => i.id === id); const p = it.getCenter(new (it.root.position.constructor)());
  p.project(a.engine.camera); return [ (p.x+1)/2*innerWidth, (1-p.y)/2*innerHeight ]; }"""
POINT = """(what) => { const a = window.labApp; const V = a.engine.camera.position.constructor; let p;
  if (what === 'slot') { const s = a.equipment.slots[0]; p = s.rack.localToWorld(s.local.clone()).add(new V(0, 0.12, 0)); }
  if (what === 'mouth') { p = a.flow.tube.getMouth(new V()); }
  if (what === 'tubeMid') { p = a.flow.tube.getCenter(new V()); }
  if (what === 'cuso4') { p = a.equipment.bottles.cuso4.getMouth(new V()); }
  p.project(a.engine.camera); return [ (p.x+1)/2*innerWidth, (1-p.y)/2*innerHeight ]; }"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
        pg = await b.new_page(viewport={'width':1280,'height':760})
        errs=[]; toasts=[]
        pg.on('console', lambda m: errs.append(f'[{m.type}] {m.text}') if m.type in ('error',) else None)
        pg.on('pageerror', lambda e: errs.append(f'[pageerror] {e}'))
        await pg.goto('http://localhost:4173/', wait_until='load'); await pg.wait_for_timeout(2500)
        step = lambda: pg.evaluate("labApp.flow.step.id")
        async def toast(): return await pg.evaluate("document.getElementById('toast').innerText")
        async def click_item(i, wait=900):
            x,y = await pg.evaluate(SCREEN, i); await pg.mouse.click(x,y); await pg.wait_for_timeout(wait)
        async def move_to(what):
            x,y = await pg.evaluate(POINT, what); await pg.mouse.move(x,y, steps=4); await pg.wait_for_timeout(700); return x,y
        await pg.locator('#panel').get_by_role('button', name='العربية' if LANG=='ar' else 'English').click(); await pg.wait_for_timeout(800)
        await pg.locator('#panel button.choice.primary').click(); await pg.wait_for_timeout(1500)
        await pg.screenshot(path=SHOT+'01_welcome.png'); print('1', await step())
        await pg.locator('#panel .actions .btn.primary').click(); await pg.wait_for_timeout(900)
        print('2', await step())
        await pg.screenshot(path=SHOT+'02_meet.png')
        for i in ['tube1','bottleCuSO4','nail','pipette']: await click_item(i)
        await pg.wait_for_timeout(1200); print('3 after meet', await step())
        await pg.screenshot(path=SHOT+'03_ppe.png')
        for i in ['goggles','gloves']:
            x,y = await pg.evaluate(SCREEN, i)
            hit = await pg.evaluate(f"""(() => {{ const a=labApp; const r=new (a.desktop.raycaster.constructor)(); const P={{x:{x}/innerWidth*2-1, y:-({y}/innerHeight*2-1)}}; r.setFromCamera(P, a.engine.camera); const res=a.interaction.raycast(r.ray.origin, r.ray.direction); return res ? (res.item ? 'item:'+res.item.id : 'target:'+res.hit.object.name) : 'none'; }})()""")
            await click_item(i)
            print('   click', i, (round(x),round(y)), hit, await pg.evaluate("JSON.stringify(labApp.flow.state.ppe) + ' enabled=' + labApp.interaction.enabled + ' mode=' + labApp.flow.state.mode + ' held=' + (labApp.desktop.it.held && labApp.desktop.it.held.id)"))
        await pg.wait_for_timeout(1200); print('4 after ppe', await step())
        await click_item('tube1'); print('5 tube grabbed ->', await step())
        await move_to('slot'); await pg.screenshot(path=SHOT+'05_place.png')
        x,y = await pg.evaluate(POINT, 'slot'); await pg.mouse.click(x,y); await pg.wait_for_timeout(1500)
        print('6 after place', await step(), 'slot occupied', await pg.evaluate("!!labApp.equipment.slots[0].occupant"))
        await click_item('bottleH2O'); print('7 water ->', await step(), '| toast:', await toast())
        await click_item('bottleCuSO4'); print('8 cuso4 ->', await step())
        await move_to('mouth'); await pg.keyboard.down('f'); await pg.wait_for_timeout(2500); await pg.screenshot(path=SHOT+'08_pour.png')
        for _ in range(20):
            v = await pg.evaluate("labApp.flow.tube.volume");
            if v >= 7.99: break
            await pg.wait_for_timeout(700)
        await pg.wait_for_timeout(1500)
        print('9 poured', await pg.evaluate("labApp.flow.tube.volume.toFixed(2)"), 'still holding F; step', await step(), '| bottle', await pg.evaluate("labApp.equipment.bottles.cuso4.volume.toFixed(1)"))
        await pg.keyboard.up('f'); await pg.wait_for_timeout(1200)
        print('   after release: tube', await pg.evaluate("labApp.flow.tube.volume.toFixed(2)"), 'stream visible', await pg.evaluate("labApp.pour.stream.mesh ? labApp.pour.stream.mesh.visible : 'n/a'"))
        await pg.keyboard.press('g'); await pg.wait_for_timeout(1200)
        print('9b step', await step())
        await click_item('pipette'); print('9c pipette ->', await step())
        await move_to('cuso4'); await pg.screenshot(path=SHOT+'09_dip.png')
        print('   in liquid', await pg.evaluate("!!labApp.pipette.inLiquid"))
        await pg.keyboard.down('f'); await pg.wait_for_timeout(500); await pg.keyboard.up('f'); await pg.wait_for_timeout(1500)
        await pg.wait_for_timeout(800)
        print('9d pipette volume', await pg.evaluate("labApp.equipment.pipette.volume.toFixed(2)"), 'step', await step())
        # switch language mid-task; progress must stay
        before = await pg.evaluate("JSON.stringify([labApp.flow.step.id, labApp.flow.tube.volume, labApp.equipment.pipette.volume])")
        await pg.keyboard.press('l') if False else None
        await pg.evaluate("labApp.dispatch ? labApp.dispatch('toggleLang') : null"); await pg.wait_for_timeout(700)
        after = await pg.evaluate("JSON.stringify([labApp.flow.step.id, labApp.flow.tube.volume, labApp.equipment.pipette.volume])")
        print('   language switch keeps progress:', before == after, before, after, await pg.evaluate("document.documentElement.lang"))
        await pg.screenshot(path=SHOT+'09e_lang_switched.png')
        await pg.evaluate("labApp.dispatch ? labApp.dispatch('toggleLang') : null"); await pg.wait_for_timeout(700)
        await move_to('mouth'); print('   over tube', await pg.evaluate("!!labApp.pipette.overTarget"))
        await pg.keyboard.down('f'); await pg.wait_for_timeout(1200); await pg.screenshot(path=SHOT+'09f_drops.png')
        for _ in range(40):
            v = await pg.evaluate("labApp.flow.tube.volume")
            if v >= 9.999: break
            await pg.wait_for_timeout(500)
        await pg.wait_for_timeout(1000); await pg.keyboard.up('f'); await pg.wait_for_timeout(1500)
        print('9g tube', await pg.evaluate("labApp.flow.tube.volume.toFixed(3)"), 'dropper left', await pg.evaluate("labApp.equipment.pipette.volume.toFixed(2)"), 'step', await step(), '| toast:', await toast())
        await pg.screenshot(path=SHOT+'09g_10ml.png')
        await pg.keyboard.press('g'); await pg.wait_for_timeout(1200)
        await click_item('nail'); print('10 nail ->', await step())
        await move_to('mouth'); await pg.screenshot(path=SHOT+'10_nail.png')
        x,y = await pg.evaluate(POINT, 'mouth'); await pg.mouse.click(x,y); await pg.wait_for_timeout(2500)
        print('11 after insert', await step(), 'insert', await pg.evaluate("!!labApp.flow.tube.insert"))
        await pg.evaluate("labApp.reaction.active[0].t = 18"); await pg.wait_for_timeout(1500)
        await pg.screenshot(path=SHOT+'11_watch_mid.png')
        print('   tube', await pg.evaluate('''(() => { const tb = labApp.flow.tube; const V = labApp.engine.camera.position.constructor; const w = tb.root.getWorldPosition(new V());
           let vis = true; let o = tb.root; while (o) { if (!o.visible) vis = false; o = o.parent; }
           return JSON.stringify({pos: [w.x.toFixed(3), w.y.toFixed(3), w.z.toFixed(3)], visibleChain: vis, liquid: tb.liquid.visible, vol: tb.volume, parent: tb.root.parent && tb.root.parent.name, state: tb.state, slot: !!tb.slot, nailParent: labApp.equipment.nail.root.parent.name, scale: tb.root.scale.toArray()}); })()'''))
        await pg.evaluate("labApp.reaction.active[0].t = 39.9"); await pg.wait_for_timeout(2000)
        await pg.screenshot(path=SHOT+'12_watch_done.png'); print('12 reaction', await pg.evaluate("labApp.flow.state.reaction"))
        await pg.locator('#panel .actions .btn.primary').click(); await pg.wait_for_timeout(900); print('13', await step())
        await click_item('magnifier'); print('14 magnifier held', await pg.evaluate("labApp.equipment.magnifier.state"))
        await move_to('tubeMid'); await pg.wait_for_timeout(2500)
        await pg.screenshot(path=SHOT+'14_magnify.png'); print('15 magnified', await pg.evaluate("labApp.flow.state.magnified"))
        await pg.keyboard.press('g'); await pg.wait_for_timeout(800)
        await pg.locator('#panel .actions .btn.primary').click(); await pg.wait_for_timeout(1200); print('16', await step())
        await click_item('tileCu', 1200); await pg.screenshot(path=SHOT+'16_why_wrong.png'); print('17 why answer', await pg.evaluate("labApp.flow.state.why.answer"))
        await click_item('tileFe', 1200); print('18 why answer', await pg.evaluate("labApp.flow.state.why.answer"))
        await pg.screenshot(path=SHOT+'18_why_right.png')
        await pg.locator('#panel .actions .btn.primary').click(); await pg.wait_for_timeout(900); print('18b', await step())
        await pg.screenshot(path=SHOT+'18b_ions.png')
        await pg.locator('#panel .actions .btn.primary').click(); await pg.wait_for_timeout(900); print('18c', await step())
        await pg.locator('#panel .choices .choice', has_text='H₂(g)').click(); await pg.locator('#panel .choices .choice', has_text='Cu(s)').click()
        await pg.locator('#panel .actions .btn.primary').click(); await pg.wait_for_timeout(700)
        print('   builder', await pg.evaluate("labApp.flow.state.builder.result")); await pg.screenshot(path=SHOT+'18d_eq_wrong.png')
        await pg.locator('#panel .choices .choice', has_text='H₂(g)').click(); await pg.locator('#panel .choices .choice', has_text='FeSO₄(aq)').click()
        await pg.locator('#panel .actions .btn.primary').click(); await pg.wait_for_timeout(700)
        print('   builder', await pg.evaluate("labApp.flow.state.builder.result")); await pg.screenshot(path=SHOT+'18e_eq_right.png')
        await pg.locator('#panel .actions .btn.primary').click(); await pg.wait_for_timeout(900); print('19', await step())
        answers = await pg.evaluate("import('/src/chem/content.js').then(m => m.QUIZ.map(q => q.answer))")
        for qi, ans in enumerate(answers):
            if qi == 0:
                await pg.locator('#panel .choices .choice').nth((ans+1)%3).click(); await pg.wait_for_timeout(700)
                await pg.screenshot(path=SHOT+'20_quiz_wrong.png')
            await pg.locator('#panel .choices .choice').nth(ans).click(); await pg.wait_for_timeout(600)
            await pg.locator('#panel .actions .btn.primary').click(); await pg.wait_for_timeout(700)
        print('21 end', await step(), await pg.evaluate("JSON.stringify(labApp.flow.score())"))
        await pg.screenshot(path=SHOT+'21_end.png')
        # pause / resume, then restart
        await pg.evaluate("labApp.dispatch('pause')"); await pg.wait_for_timeout(500); print('22 paused', await pg.evaluate("labApp.flow.state.mode"))
        await pg.evaluate("labApp.dispatch('resume')"); await pg.wait_for_timeout(500); print('   resumed', await pg.evaluate("labApp.flow.state.mode"))
        await pg.evaluate("labApp.dispatch('restart')"); await pg.wait_for_timeout(1500)
        print('23 restart', await step(), await pg.evaluate("JSON.stringify({tube: labApp.flow.tube.volume, bottle: labApp.equipment.bottles.cuso4.volume, dropper: labApp.equipment.pipette.volume, nail: labApp.equipment.nail.root.parent.name, insert: !!labApp.flow.tube.insert})"))
        await pg.screenshot(path=SHOT+'23_restart.png')
        print('ERRORS', errs[:10])
        await b.close()
asyncio.run(main())
