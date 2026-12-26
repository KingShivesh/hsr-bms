import { Component } from "react";
import RetryNotice from "./RetryNotice.jsx";
import { supportLink } from "../product/context.js";
import Button from "./ui/Button.jsx";
import { isPageAssetError, reloadCurrentPage } from "../pageRecovery.js";

export default class RouteErrorBoundary extends Component {
  state = { failed: false, assetFailure: false };

  static getDerivedStateFromError(error) {
    return { failed: true, assetFailure: isPageAssetError(error) };
  }

  componentDidCatch(error) {
    console.error("Page could not render", error);
  }

  render() {
    if (this.state.failed) {
      const { assetFailure } = this.state;
      return <div className="page">
        <RetryNotice
          message="This page could not open."
          detail={assetFailure
            ? "A connection problem or app update interrupted this page. Reload to try again. Saved orders are kept; unsaved form edits may be lost."
            : "Retry this page, or reload the app if the problem continues. Saved orders are kept; unsaved form edits may be lost."}
          retryLabel={assetFailure ? "Reload page" : "Retry"}
          onRetry={assetFailure ? () => reloadCurrentPage() : () => this.setState({ failed: false, assetFailure: false })}
        />
        {!assetFailure && <Button variant="secondary" size="sm" icon="ti-refresh" onClick={() => reloadCurrentPage()}>Reload page</Button>}
        <a className="product-support-link" href={supportLink()}>Contact support</a>
      </div>;
    }
    return this.props.children;
  }
}
