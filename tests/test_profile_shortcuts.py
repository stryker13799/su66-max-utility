import struct
import threading
import unittest

from playwright.sync_api import expect, sync_playwright

from desktop.launcher import Handler, ThreadingHTTPServer
from studio import Board


class ShortcutTests(unittest.TestCase):
    def setUp(self):
        self.mapping = {"2-2": 61957, "2-3": 61958, "2-4": 61957, "2-5": 61697}
        self.physical = [10, 11, 13, 61697]
        self.blocked = None
        self.fail_on = None
        self.writes = []
        self.board = Board()
        self.board.keys = {(2, col): code for col, code in enumerate(self.physical, start=2)}
        self.board.profile = lambda: 0
        self.board.packet = self.packet

    def packet(self, raw, echo=None):
        cmd = list(raw)
        response = bytearray(64)
        response[:len(cmd)] = bytes(cmd)
        if cmd[:2] == [3, 3]:
            address = f"{cmd[3]}-{cmd[4]}"
            struct.pack_into("<H", response, 5, self.mapping[address])
        elif cmd[:2] == [3, 4]:
            address = f"{cmd[3]}-{cmd[4]}"
            if address == self.fail_on:
                raise OSError("Simulated failed write")
            self.mapping[address] = struct.unpack_from("<H", bytes(cmd), 5)[0]
            self.writes.append(address)
        elif cmd[:2] == [6, 1]:
            response[4] = f"{cmd[2]}-{cmd[3]}" == self.blocked
        return bytes(response)

    def test_partial_shortcut_swap_restores_previous_mapping(self):
        previous = self.mapping.copy()
        args = dict(target="remap", layer=1, system=0, profile=0, codes={"2-2": 61958, "2-3": 61957})
        args["originals"] = {key:self.packet([3,3,1,2,int(key[-1])]).hex() for key in args["codes"]}
        self.blocked = "2-3"
        with self.assertRaisesRegex(ValueError, "advanced binding"):
            self.board.save_selection(args)
        self.assertFalse(self.writes)
        self.blocked = None
        self.fail_on = "2-3"
        with self.assertRaisesRegex(ValueError, "restored"):
            self.board.save_selection(args)
        self.assertEqual(self.mapping, previous)

    def test_profile_switch_after_restore_read_does_not_write_to_new_profile(self):
        active = 0
        recovering = False
        write_profiles = []
        self.board.profile = lambda: active

        def change_profile(cmd, echo=None):
            nonlocal active, recovering
            if list(cmd[:2]) == [3, 4]:
                write_profiles.append(active)
                if cmd[4] == 3:
                    recovering = True
                    raise OSError("Second write failed")
            result = self.packet(cmd, echo)
            if recovering and list(cmd[:5]) == [3, 3, 1, 2, 2]:
                active = 1
            return result

        self.board.packet = change_profile
        originals = {f"2-{col}":self.packet([3,3,1,2,col]).hex() for col in (2,3)}
        with self.assertRaisesRegex(ValueError, "Recovery needs attention"):
            self.board.save_selection(dict(target="remap", layer=1, system=0, profile=0, originals=originals,
                                           codes={"2-2":61958,"2-3":61957}))
        self.assertNotIn(1,write_profiles)

    def test_move_one_of_two_shortcuts_with_visible_conflict(self):
        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        server.host = f"127.0.0.1:{server.server_port}"
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        layer_reads = []
        system = 0
        current_profile = 0
        switch_during_snapshot = False

        def shortcuts():
            return [[value-61957, 1, self.physical[i], i+2] for i,value in enumerate(self.mapping.values())
                    if value in (61957,61958)]

        def device(route):
            nonlocal current_profile
            request = route.request.post_data_json
            action, data = request["action"], request["data"]
            if switch_during_snapshot and action == "snapshot" and data["target"] == "remap":
                current_profile = 1
            if action == "connect":
                result = dict(session=1, profile=current_profile, count=3, minimum=1, firmware="test",
                              keys=[[2,i+2,v] for i,v in enumerate(self.physical)], effects={"0":20},
                              names=["Daily","Games","Work"], groups={}, factoryCodes=[], shortcutKeys=shortcuts())
            elif data["profile"] != current_profile:
                return route.fulfill(json={"error":"Profile changed", "activeProfile":current_profile})
            elif action == "hw_quick":
                result = dict(base=[3,0,80,10,0,0],rate=0,rates=[0],dual=True)
            elif action == "layer":
                layer_reads.append(data["layer"])
                result = dict(system=system,mapping={key:[value,value] for key,value in self.mapping.items()})
            elif action == "snapshot":
                result = {f"{r}-{c}": self.packet([3,3,data["layer"],r,c]).hex() if data["target"]=="remap" else
                          "00"*23+"100e"+"00"*39 for r,c in data["positions"]}
            elif action == "telemetry":
                result = dict(depth=0,scan=None,frame=None)
            elif action == "save_selection":
                try:
                    result = self.board.save_selection(data)
                except ValueError as error:
                    return route.fulfill(json={"error":str(error)})
            elif action == "shortcuts":
                result = shortcuts()
            else:
                self.fail(action)
            route.fulfill(json={"value":result})

        with sync_playwright() as pw:
            page = pw.chromium.launch(channel="chrome").new_page(viewport={"width":390,"height":844})
            page.route("**/api",device)
            page.goto("http://"+server.host)
            shortcut = page.get_by_role("button",name="Edit profile shortcuts")
            expect(shortcut).to_be_enabled()
            chord = page.locator("#shortcutCaption").inner_text()
            expect(shortcut).to_have_accessible_name(chord + ", edit profile shortcuts")
            shortcut.click()
            expect(page.locator("#shortcutContext")).to_contain_text("Windows")
            expect(page.locator("#shortcutFrom option")).to_have_count(2)
            page.locator("#shortcutFrom").select_option("2-4")
            page.locator("#shortcutKey").select_option("2-5")
            save = page.get_by_role("button",name="Save shortcut")
            expect(save).to_be_disabled()
            page.locator("#shortcutKey").select_option("2-3")
            expect(page.locator("#shortcutOutcome")).to_contain_text("Fn + J will take")
            self.assertFalse(self.writes)
            self.mapping["2-3"] = 0
            save.click()
            expect(page.locator("#shortcutOutcome")).to_contain_text("keymap changed")
            expect(save).to_be_disabled()
            self.assertFalse(self.writes)
            page.keyboard.press("Escape")
            self.mapping["2-3"] = 61958
            shortcut.click()
            page.locator("#shortcutFrom").select_option("2-4")
            page.locator("#shortcutKey").select_option("2-3")
            self.fail_on = "2-3"
            reads_before = len(layer_reads)
            save.click()
            expect(page.locator("#shortcutOutcome")).to_contain_text("Original key settings restored")
            expect(save).to_be_enabled()
            self.assertGreater(len(layer_reads), reads_before)
            expect(page.locator("#shortcutFrom")).to_have_value("2-4")
            expect(page.locator("#shortcutKey")).to_have_value("2-3")
            system = 1
            save.click()
            expect(page.locator("#shortcutOutcome")).to_contain_text("keymap changed")
            expect(save).to_be_disabled()
            self.assertFalse(self.writes)
            page.keyboard.press("Escape")
            system = 0
            shortcut.click()
            page.locator("#shortcutFrom").select_option("2-4")
            page.locator("#shortcutKey").select_option("2-3")
            save.click()
            expect(save).to_be_enabled()
            self.fail_on = None
            save.click()
            expect(page.locator("#shortcutDialog")).to_be_hidden()
            self.assertEqual(self.mapping,{"2-2":61957,"2-3":61957,"2-4":61958,"2-5":61697})
            expect(shortcut).to_be_focused()
            shortcut.click()
            page.locator("#shortcutSlot").select_option("2")
            expect(page.locator("#shortcutFromRow")).to_be_hidden()
            page.locator("#shortcutKey").select_option("2-4")
            expect(page.locator("#shortcutOutcome")).to_contain_text("This replaces")
            self.assertEqual(self.writes,["2-3","2-4"])
            self.mapping["2-4"] = 13
            page.locator("#shortcutLayer").select_option("0")
            page.locator("#shortcutKey").select_option("2-4")
            prompts = []
            def cancel(dialog):
                prompts.append(dialog.message)
                dialog.dismiss()
            page.once("dialog",cancel)
            save.click()
            self.assertEqual(self.writes,["2-3","2-4"])
            self.assertIn("J",prompts[0])
            expect(page.locator("#shortcutDialog")).to_be_visible()
            page.once("dialog",lambda dialog:dialog.accept())
            save.click()
            expect(page.locator("#shortcutDialog")).to_be_hidden()
            self.assertEqual(self.mapping["2-4"],61959)
            for action, name in [(41,"Esc"), (224,"L Ctrl"), (0,None), (1,None)]:
                self.mapping["2-4"] = action
                shortcut.click()
                page.locator("#shortcutSlot").select_option("2")
                page.locator("#shortcutLayer").select_option("0")
                page.locator("#shortcutKey").select_option("2-4")
                if name:
                    expect(page.locator("#shortcutOutcome")).to_contain_text("J will no longer send " + name)
                    before = len(self.writes)
                    page.once("dialog",cancel)
                    save.click()
                    self.assertIn(name,prompts[-1])
                    self.assertEqual(len(self.writes),before)
                    page.once("dialog",lambda dialog:dialog.accept())
                save.click()
                expect(page.locator("#shortcutDialog")).to_be_hidden()
                self.assertEqual(self.mapping["2-4"],61959)
            shortcut.click()
            page.locator("#shortcutKey").select_option("2-4")
            before = self.writes.copy()
            switch_during_snapshot = True
            save.click()
            expect(page.locator("#profile")).to_have_value("1")
            expect(page.locator("#shortcutDialog")).to_be_hidden()
            expect(page.locator("#message")).to_contain_text("A save was interrupted. Check 1 · Daily")
            self.assertEqual(self.writes,before)
            page.context.close()
