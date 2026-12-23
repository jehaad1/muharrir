import { Fragment } from "react";

/** Letters that may not fit a day: a phone's day at 320 px is too narrow for "home". */
const LONG = 3;

/**
 * The name of an event with a box around each long word, so that a narrow day can shorten the word with an ellipsis
 * instead of cutting a letter in half (`.muharrir-db-word`). The text stays the same, and where days are wide the boxes
 * do nothing.
 */
export function Words({ text }: { readonly text: string }): React.JSX.Element {
  let at = 0;
  return (
    <>
      {text.split(/(\s+)/).map((part) => {
        const key = at;
        at += part.length;
        return part.trim().length < LONG ? (
          <Fragment key={key}>{part}</Fragment>
        ) : (
          <span key={key} className="muharrir-db-word">
            {part}
          </span>
        );
      })}
    </>
  );
}
