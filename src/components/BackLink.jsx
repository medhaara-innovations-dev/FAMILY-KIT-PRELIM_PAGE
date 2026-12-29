import { Link, useNavigate } from "react-router-dom";
import { goBack } from "./documentReturn.js";

/**
 * A header Back link: steps back to the previous screen (so the phone's own back gesture does not return to the page
 * just left), or opens `to` when the app was opened on this screen.
 */
export default function BackLink({ to, ...props }) {
  const navigate = useNavigate();
  return <Link to={to} {...props} onClick={(event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    goBack(navigate, to);
  }} />;
}
