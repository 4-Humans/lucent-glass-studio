# Changelog

What changed in each version of Lucent Glass Studio, newest first. The same notes are on the [Releases](https://github.com/4-Humans/lucent-glass-studio/releases) page.

## 1.0.2 (2026-12-16)

- **README.** The [Lucent Glass](https://community.obsidian.md/themes/lucent-glass) theme is a link wherever the README names it. Nothing else changed.

## 1.0.1 (2026-12-16)

- **Family links.** In the README, [Lucent Glass](https://community.obsidian.md/themes/lucent-glass), [GistWise](https://community.obsidian.md/plugins/gistwise) and [Graph Color Legend](https://community.obsidian.md/plugins/graph-color-legend) now open their pages in the Obsidian community catalog. Nothing else changed.

## 1.0.0 (2026-12-16)

The first stable version. The plugin is the same as in 0.9.4. The README now says how Lucent Glass Studio works together with [Lucent Glass](https://community.obsidian.md/themes/lucent-glass), [GistWise](https://community.obsidian.md/plugins/gistwise) and [Graph Color Legend](https://community.obsidian.md/plugins/graph-color-legend).

## 0.9.4 (2026-12-16)

Choose where the highlight glows.

- **Where it glows.** A new page in Selected item → More. Turn the coloured edge on or off under the mouse, in the file tree, the settings window, menus, the palette and search, and Graph Color Legend. The sample on top shows the result. It needs Lucent Glass 0.9.4.
- **Only what you have.** The Graph Color Legend row is shown only while that plugin is on, and GistWise is named only while it is on. On a phone the page has the file tree only.
- **Words that fit the look.** The descriptions say what glows in the shape you chose: in the bar, menus and lists have no coloured edge.

## 0.9.3 (2026-12-16)

Your exact accent colour, notices above the GistWise button, Esc in dropdown lists.

- **Readable text on accent.** A new setting in Text and colour. On, as before, fills in the accent colour get darker under white text. Off, fills keep your exact accent colour, with white or black text by its lightness. It needs Lucent Glass 0.9.3.
- **Notices above the GistWise button.** On a phone, notices no longer cover the floating search button of GistWise 1.6.0: they stand above it. A tall stack that would go past the top of the screen stays in its usual place, and the place is worked out again when a notice goes away.
- **Esc closes an open dropdown list.** In the settings, Esc now closes a dropdown list that is open, as with Obsidian's own theme, and the settings window stays open.

## 0.9.2 (2026-12-15)

Sliders on the phone.

- **Sliders on the phone.** Dragging a slider no longer moves the settings page along with it, so the value follows the finger. A drag that is cancelled puts the value back.
- **The handle stays on the slider.** After rows appear, scroll or change size, the handle always sits on the slider at its value.
- **The number beside a slider.** It shows the value the slider really has, takes a typed number with a comma or a point and rounds it to the slider's step, and is off while the slider is off.
- **↺ beside a slider.** It brings back the recommended value in one smooth move and does nothing while the slider is off.

## 0.9.1 (2026-12-15)

Fixes after two rounds of code review.

- **Readable warnings.** In the dark theme the warning line in the settings is lighter and reads well on highlighted rows too.
- **The settings window.** It opens see-through, without a Windows frame, and gets its own fill back when the plugin is turned off, also after a close that was called off. It is found when Obsidian moves the settings into it a moment later, and a window of another plugin opened at the same time is left as it is. Dragging the window by its top strip ends cleanly when the pointer is cancelled, lost or let go outside the window.
- **A damaged settings file is never written over by itself.** The plugin keeps a copy of it next to data.json and names the copy in the settings; a button there writes your settings over the damaged file. Values of the wrong kind are not applied. When your changes cannot be saved, the settings say so.
- **Settings with Sync.** A late echo of the plugin's own write is no longer taken for a change from another device, and a file that cannot be read is no longer taken for a missing one.
- **Load from file.** The load and its write are one step, and a second load waits for the first. When a load has to be dropped, the changes you made before it are kept. A notice tells whether the loaded settings were saved.
- **Save to file.** Settings this version does not understand are left out, and a notice says so. When the settings file was made by a newer version, saving to a file is off.
- **Cleaner unload.** Timers, window changes and marks of every part go away when the plugin is turned off.

## 0.9.0 (2026-12-15)

Release candidate for 1.0.

- **↺ only when it is needed.** The button that brings back our recommended value now shows only when the value differs from it. It comes in over 350 ms and leaves over 250 ms, the control beside it moving along; with less motion it appears at once. The empty places beside action buttons are gone.
- **Safer settings with Sync.** Before a write the plugin checks that data.json is still the file it read; when another device changed it meanwhile, it reads it again and keeps both changes. An unreadable file is no longer taken for a broken one, and nothing is written over it.
- **Load from file.** Only a whole saved file is accepted. A copy of the current settings is made first, and nothing changes when the settings file cannot be written.
- **Cleaner unload.** Timers, window changes and attributes of other plugins go back when Lucent Glass Studio is turned off.
- **Less work.** The marks for the theme run at most a few times a frame, and the sliders no longer search the page on every change.

## 0.4.2 (2026-12-14)

Goes with Lucent Glass 0.4.3, whose stylesheet now passes the directory's CSS checks.

- **Marks instead of `:has`.** The theme no longer asks the browser to look up a parent (`:has`) in its 95 places. The plugin now marks those places itself, once per change of the page: the active first tab, the open graph, the kind of a list window and so on. It looks the same as before, and the theme does less work while you type and click.
- **The theme's last forced rules.** Eight rules that must win over Obsidian's own forced values (less motion, the left drawer on phones, GistWise's find colour) moved from the theme into the plugin. They work only while Lucent Glass is on.
- **The theme in the directory.** About → «Open the theme in the directory» opens Lucent Glass in Obsidian's theme directory, where you can update it and read about it.

## 0.4.1 (2026-12-14)

Smaller fixes after the first review of Obsidian's community directory.

- **Styles the Obsidian way.** Places that moved or sized a panel now use Obsidian's style helpers and CSS custom properties, and the plugin's stylesheet no longer forces any rule. Nothing changes in how it looks.
- **Popout windows.** Code that works with a window now names it the way Obsidian asks for, so it behaves the same in every window.
- **One place for device settings.** The colour picker keeps its HEX or RGB mode only in Obsidian's own storage.

## 0.4.0 (2026-12-14)

The first public version.

- **Five looks and twelve ready sets** of the Lucent Glass theme, each with our advice and a way back to it.
- **Settings by group:** glass, background, selected item, text and colour, inside a note, dividers, toggles, window buttons and crosses, vibration.
- **Samples in the settings** show the change at once.
- **Save and load** your settings as a file to move them to another device.
- **Settings from another device.** When your settings change on another device while you are changing them here, both are kept.
- **Your accent colour comes back** when you turn the plugin off after choosing a ready set.
- Desktop, phone and tablet. English and Russian.
