import type { ComponentType } from "react";
import type { View } from "../model.ts";
import { BoardView } from "./board-view.tsx";
import { CalendarView } from "./calendar/calendar-view.tsx";
import { ChartView } from "./chart/chart-view.tsx";
import { GalleryView } from "./gallery-view.tsx";
import { ListView } from "./list-view.tsx";
import { TableView } from "./table/table-view.tsx";
import { TimelineView } from "./timeline/timeline-view.tsx";
import type { ViewProps } from "./view-props.ts";

/** The component that renders each view type (types without one are not offered in the "add view" menu). */
export const VIEW_COMPONENTS: Readonly<Partial<Record<View["type"], ComponentType<ViewProps>>>> = {
  table: TableView,
  board: BoardView,
  list: ListView,
  gallery: GalleryView,
  calendar: CalendarView,
  timeline: TimelineView,
  chart: ChartView,
};

/** View types that can be added. */
export const ADDABLE_VIEWS: readonly View["type"][] = Object.keys(
  VIEW_COMPONENTS,
) as View["type"][];
