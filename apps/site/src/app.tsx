import { onMount } from "@shadow-js/core";
import type { ParentProps } from "@shadow-js/web";
import { Search } from "./components/search.tsx";
import { adoptPage } from "./lib/state.ts";
import "./styles/site.css";

export default function App(props: ParentProps) {
  onMount(adoptPage);
  return (
    <>
      {props.children}
      <Search />
    </>
  );
}
