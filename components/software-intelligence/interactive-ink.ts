export type InteractiveColorEvent = {
  currentTarget: {
    style: {
      color: string;
    };
  };
};

export function interactiveInkProps(resting: string, active: string) {
  const setColor = (event: InteractiveColorEvent, color: string) => {
    event.currentTarget.style.color = color;
  };

  return {
    onMouseEnter: (event: InteractiveColorEvent) => setColor(event, active),
    onMouseLeave: (event: InteractiveColorEvent) => setColor(event, resting),
    onFocus: (event: InteractiveColorEvent) => setColor(event, active),
    onBlur: (event: InteractiveColorEvent) => setColor(event, resting),
  };
}
