/**
 * The parts of the plugin (former trial inserts of the theme), in the order they start.
 * «Устройство плагина.md», section 4: 23 parts, carried over one by one (step 2).
 */
import type { Part, PartContext } from "../core/part";
import { FoldMotion } from "./fold-motion";
import { SheetMotion } from "./sheet-motion";
import { PopMotion } from "./pop-motion";
import { SelectSheet } from "./select-sheet";
import { Sliders } from "./sliders";
import { HitArea } from "./hit-area";
import { OutsideClose } from "./outside-close";
import { GlassFloor } from "./glass-floor";
import { Marquee } from "./marquee";
import { FieldAboveKeyboard } from "./field-above-keyboard";
import { NoticePlace } from "./notice-place";
import { SelectEsc } from "./select-esc";
import { CanvasMenu } from "./canvas-menu";
import { TableSlider } from "./table-slider";
import { ViewDrill } from "./view-drill";
import { BasesTips } from "./bases-tips";
import { GraphRoom } from "./graph-room";
import { GraphLabels } from "./graph-labels";
import { StatusRoom } from "./status-room";
import { StatusbarSync } from "./statusbar-sync";
import { TabSwitch } from "./tab-switch";
import { AccentNoReset } from "./accent-noreset";
import { AccentPicker } from "./accent-picker";
import { DangerAction } from "./danger-action";
import { ThemeSwitchHint } from "./theme-switch-hint";
import { Haptics } from "./haptics";
import { PanelButtons } from "./panel-buttons";
import { DrawerTiming } from "./drawer-timing";
import { ThemeSettingsButton } from "./theme-settings-button";
import { SettingsTabTitle } from "./settings-tab-title";
import { SettingsWindowClear } from "./settings-window-clear";
import { Marks } from "./marks";
import { Strong } from "./strong";

export const PARTS: ReadonlyArray<new (ctx: PartContext) => Part> = [FoldMotion, SheetMotion, PopMotion, SelectSheet, SelectEsc, Sliders, HitArea, OutsideClose, GlassFloor, Marquee, FieldAboveKeyboard, NoticePlace, CanvasMenu, TableSlider, ViewDrill, BasesTips, GraphRoom, GraphLabels, StatusRoom, StatusbarSync, TabSwitch, AccentNoReset, AccentPicker, DangerAction, ThemeSwitchHint, Haptics, PanelButtons, DrawerTiming, ThemeSettingsButton, SettingsTabTitle, SettingsWindowClear, Marks, Strong];
