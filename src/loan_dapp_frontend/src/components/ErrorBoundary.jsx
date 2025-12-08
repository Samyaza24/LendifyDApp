// components/ErrorBoundary.jsx
import React from 'react';

class ErrorBoundary extends React.Component {
    constructor(props) {
        super(props);
        this.state = {
            hasError: false,
            error: null,
            errorInfo: null
        };
    }

    static getDerivedStateFromError(error) {
        return { hasError: true };
    }

    componentDidCatch(error, errorInfo) {
        console.error('ErrorBoundary caught an error:', error, errorInfo);
        this.setState({
            error: error,
            errorInfo: errorInfo
        });
    }

    handleReset = () => {
        this.setState({ hasError: false, error: null, errorInfo: null });
        window.location.reload();
    };

    render() {
        if (this.state.hasError) {
            return (
                <div style={{
                    minHeight: '100vh',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: 'linear-gradient(135deg, #1a202c 0%, #2d3748 100%)',
                    padding: '20px'
                }}>
                    <div style={{
                        maxWidth: '600px',
                        width: '100%',
                        background: 'rgba(239, 68, 68, 0.1)',
                        border: '2px solid #ef4444',
                        borderRadius: '20px',
                        padding: '40px',
                        textAlign: 'center'
                    }}>
                        <div style={{
                            fontSize: '4rem',
                            marginBottom: '20px'
                        }}>⚠️</div>

                        <h1 style={{
                            color: '#ef4444',
                            fontSize: '2rem',
                            marginBottom: '16px',
                            fontWeight: '700'
                        }}>
                            Something Went Wrong
                        </h1>

                        <p style={{
                            color: '#cbd5e0',
                            fontSize: '1.1rem',
                            lineHeight: '1.6',
                            marginBottom: '24px'
                        }}>
                            The application encountered an unexpected error. This has been logged and we'll look into it.
                        </p>

                        {this.state.error && (
                            <details style={{
                                background: 'rgba(0, 0, 0, 0.3)',
                                border: '1px solid #4a5568',
                                borderRadius: '8px',
                                padding: '16px',
                                marginBottom: '24px',
                                textAlign: 'left',
                                cursor: 'pointer'
                            }}>
                                <summary style={{
                                    color: '#a0aec0',
                                    fontSize: '0.9rem',
                                    marginBottom: '12px',
                                    fontWeight: '600'
                                }}>
                                    Error Details (for developers)
                                </summary>
                                <pre style={{
                                    color: '#ef4444',
                                    fontSize: '0.85rem',
                                    whiteSpace: 'pre-wrap',
                                    wordBreak: 'break-word',
                                    margin: 0,
                                    fontFamily: 'monospace'
                                }}>
                                    {this.state.error.toString()}
                                    {this.state.errorInfo && this.state.errorInfo.componentStack}
                                </pre>
                            </details>
                        )}

                        <button
                            onClick={this.handleReset}
                            style={{
                                background: 'linear-gradient(45deg, #ef4444, #dc2626)',
                                border: 'none',
                                color: 'white',
                                padding: '14px 32px',
                                borderRadius: '10px',
                                fontSize: '1rem',
                                fontWeight: '700',
                                cursor: 'pointer',
                                transition: 'all 0.2s',
                                boxShadow: '0 4px 15px rgba(239, 68, 68, 0.3)'
                            }}
                            onMouseOver={(e) => {
                                e.target.style.transform = 'translateY(-2px)';
                                e.target.style.boxShadow = '0 6px 20px rgba(239, 68, 68, 0.4)';
                            }}
                            onMouseOut={(e) => {
                                e.target.style.transform = 'translateY(0)';
                                e.target.style.boxShadow = '0 4px 15px rgba(239, 68, 68, 0.3)';
                            }}
                        >
                            🔄 Reload Application
                        </button>

                        <p style={{
                            color: '#718096',
                            fontSize: '0.85rem',
                            marginTop: '20px',
                            lineHeight: '1.5'
                        }}>
                            If this problem persists, please try clearing your browser cache or contact support.
                        </p>
                    </div>
                </div>
            );
        }

        return this.props.children;
    }
}

export default ErrorBoundary;
