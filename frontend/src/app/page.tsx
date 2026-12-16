"use client";

import React, {useState, useEffect} from 'react';
import {LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer} from 'recharts';

const fallbackData = [
    {time: "0h", TP53_S315: 0, EGFR_Y1068: 0, AKT1_S473: 0},
    {time: "2h", TP53_S315: 1.6, EGFR_Y1068: -1.3, AKT1_S473: 0.1},
    {time: "4h", TP53_S315: 3.1, EGFR_Y1068: -2.5, AKT1_S473: -2.4},
    {time: "8h", TP53_S315: 4.6, EGFR_Y1068: -3.7, AKT1_S473: -2.6},
];

export default function Dashboard() {
    const [data, setData] = useState(fallbackData);
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        const fetchData = async () => {
            setLoading(true);
            try {
                const res = await fetch('http://localhost:8000/api/v1/visualize');
                if (res.ok) {
                    const apiData = await res.json();
                    if (Array.isArray(apiData) && apiData.length > 0) {
                        // setData(apiData);
                    }
                }
            } catch (err) {
                console.log("Using fallback dummy data for visualization.", err);
            } finally {
                setLoading(false);
            }
        };
        fetchData();
    }, []);

    const handleExport = () => {
        // THE FIX: We added ?study_id=1 to tell the backend exactly what to export
        window.open('http://localhost:8000/api/v1/export?study_id=1', '_blank');
    };

    return (
        <div className="min-h-screen bg-gray-50 flex flex-col">
            <nav className="bg-white shadow-xs border-b border-gray-200 px-6 py-4 flex justify-between items-center">
                <h1 className="text-2xl font-extrabold text-blue-700 tracking-tight">Chronos<span
                    className="text-gray-800">PTM</span></h1>
                <div className="flex space-x-4">
                    <input
                        type="text"
                        placeholder="Search Gene (e.g., TP53)..."
                        className="border border-gray-300 rounded-md px-4 py-2 text-sm focus:outline-hidden focus:ring-2 focus:ring-blue-500"
                    />
                    <button
                        className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-md text-sm font-medium transition-colors">
                        Search
                    </button>
                </div>
            </nav>

            <main className="flex-1 max-w-7xl w-full mx-auto p-6 grid grid-cols-1 lg:grid-cols-4 gap-6">

                <div className="lg:col-span-1 space-y-6">
                    <div className="bg-white p-5 rounded-lg shadow-xs border border-gray-200">
                        <h2 className="text-lg font-semibold text-gray-800 mb-4">Dataset Controls</h2>
                        <div className="space-y-4">
                            <div>
                                <label
                                    className="block text-xs font-medium text-gray-500 uppercase tracking-wider mb-1">Select
                                    Study</label>
                                <select className="w-full border border-gray-300 rounded-md p-2 text-sm bg-gray-50">
                                    <option value="1">Dummy Kinase Inhibitor Timecourse</option>
                                </select>
                            </div>
                            <button
                                onClick={handleExport}
                                className="w-full mt-4 bg-green-600 hover:bg-green-700 text-white py-2 rounded-md text-sm font-medium transition-colors flex justify-center items-center"
                            >
                                <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2"
                                          d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"></path>
                                </svg>
                                Export Wide Matrix (CSV)
                            </button>
                        </div>
                    </div>

                    <div className="bg-white p-5 rounded-lg shadow-xs border border-gray-200">
                        <h2 className="text-sm font-semibold text-gray-800 mb-2">Study Metadata</h2>
                        <p className="text-xs text-gray-600 mb-1"><strong>Condition:</strong> DrugX_10uM</p>
                        <p className="text-xs text-gray-600"><strong>Disease DOID:</strong> DOID:162</p>
                    </div>
                </div>

                <div className="lg:col-span-3 bg-white p-6 rounded-lg shadow-xs border border-gray-200">
                    <div className="flex justify-between items-center mb-6">
                        <h2 className="text-xl font-bold text-gray-800">Temporal Dynamics (Log2 Fold Change)</h2>
                        {loading && <span className="text-sm text-blue-500 animate-pulse">Fetching data...</span>}
                    </div>

                    <div className="w-full h-[500px]">
                        <ResponsiveContainer width="100%" height="100%">
                            <LineChart data={data} margin={{top: 10, right: 30, left: 0, bottom: 0}}>
                                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E5E7EB"/>
                                <XAxis dataKey="time" stroke="#6B7280" tick={{fill: '#6B7280'}}/>
                                <YAxis stroke="#6B7280" tick={{fill: '#6B7280'}}
                                       domain={['dataMin - 1', 'dataMax + 1']}/>
                                <Tooltip
                                    itemSorter={() => 0}
                                    contentStyle={{
                                        backgroundColor: '#fff',
                                        borderRadius: '8px',
                                        border: 'none',
                                        boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)'
                                    }}
                                />
                                <Legend itemSorter={null} wrapperStyle={{paddingTop: '20px'}}/>
                                <Line type="monotone" dataKey="TP53_S315" stroke="#3B82F6" strokeWidth={3} dot={{r: 4}}
                                      activeDot={{r: 6}}/>
                                <Line type="monotone" dataKey="EGFR_Y1068" stroke="#EF4444" strokeWidth={3} dot={{r: 4}}
                                      activeDot={{r: 6}}/>
                                <Line type="monotone" dataKey="AKT1_S473" stroke="#10B981" strokeWidth={3} dot={{r: 4}}
                                      activeDot={{r: 6}}/>
                            </LineChart>
                        </ResponsiveContainer>
                    </div>
                </div>

            </main>
        </div>
    );
}
