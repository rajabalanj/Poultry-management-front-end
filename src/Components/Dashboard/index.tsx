import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import HeaderCardGroup from './HeaderCardGroup';
import GraphsSection from './GraphsSection';
import BatchTable from '../Batch/BatchTable';
import { dailyBatchApi, compositionApi, shedApi, configApi, inventoryItemApi, AppConfigKey } from '../../services/api';
import { DailyBatch } from '../../types/daily_batch';
import { ShedResponse } from '../../types/shed';
import CustomDatePicker from '../Common/CustomDatePicker';
import ListModal from '../Common/ListModal'; // Import ListModal
import StyledSelect from '../Common/StyledSelect';
import { Bird, Package, Egg } from 'lucide-react';
import { useShortcuts } from '../context/KeyboardShortcutContext';
import KeyboardShortcutsIndicator from '../Common/KeyboardShortcutsIndicator';

const BATCH_DATE_KEY = 'dashboard_batch_date';

const DashboardIndex = () => {
  const navigate = useNavigate();
  const [startDate, setStartDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [endDate, setEndDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [batchDate, setBatchDate] = useState<string>(() => {
    return sessionStorage.getItem(BATCH_DATE_KEY) || new Date().toISOString().split('T')[0];
  });
  const [batches, setBatches] = useState<DailyBatch[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dateRangeError, setDateRangeError] = useState<string | null>(null); // State for validation error
  const [sheds, setSheds] = useState<ShedResponse[]>([]);
  const [selectedShedNo, setSelectedShedNo] = useState<string>("");
  // Feed usage state
  const [feedUsage, setFeedUsage] = useState<{ total_feed: number, feed_breakdown: { feed_type: string, amount: number, composition_name?: string, composition_items?: { inventory_item_id: number, inventory_item_name?: string, weight: number, unit?: string }[] }[] } | null>(null);
  // Removed unused feedError
  const [henDayDeviation, setHenDayDeviation] = useState(0);

  // Inventory usage state
  const [inventoryUsage, setInventoryUsage] = useState<{ total_used: number, breakdown: { inventory_item_id: number, amount: number, unit: string, name?: string }[] } | null>(null);

  // Modal state for feed details
  const [showFeedModal, setShowFeedModal] = useState(false);
  const [feedModalTitle, setFeedModalTitle] = useState('');
  const [feedModalItems, setFeedModalItems] = useState<string[]>([]);

  const { registerShortcuts } = useShortcuts();

  useEffect(() => {
    const unregister = registerShortcuts([
      { key: '/', description: 'Focus Batch Date', category: 'Page Actions', action: () => document.getElementById('batch-date-picker')?.focus() },
      { key: 'Alt+r', description: 'Focus Report Start Date', category: 'Report Actions', action: () => document.getElementById('report-start-date-picker')?.focus() }
    ]);
    return unregister;
  }, [registerShortcuts]);

  useEffect(() => {
    const fetchHenDayDeviation = async () => {
      try {
        const config = await configApi.getAllConfigs(AppConfigKey.HEN_DAY_DEVIATION);
        if (config && config.length > 0) {
          setHenDayDeviation(parseFloat(config[0].value) || 0);
        }
      } catch (error) {
        console.error("Failed to fetch hen day deviation config", error);
      }
    };
    fetchHenDayDeviation();
  }, []);

  const handleViewFeedDetails = (title: string, items: string[]) => {
    setFeedModalTitle(title);
    setFeedModalItems(items);
    setShowFeedModal(true);
  };

  const handleCloseFeedModal = () => {
    setShowFeedModal(false);
    setFeedModalTitle('');
    setFeedModalItems([]);
  };

  const handleDownloadReport = () => {
    const start = new Date(startDate);
    const end = new Date(endDate);

    if (start > end) {
      setDateRangeError('End Date cannot be before Start Date.');
      return;
    } else {
      setDateRangeError(null);
    }

    const selectedShed = sheds.find(s => s.shed_no === selectedShedNo);
    const selectedBatch = selectedShed ? batches.find(b => b.shed_id === selectedShed.id) : undefined;

    if (selectedShedNo && selectedBatch) {
      navigate(`/previous-day-report/${selectedBatch.batch_id}?start=${startDate}&end=${endDate}`);
    } else {
      navigate(`/previous-day-report?start=${startDate}&end=${endDate}`);
    }
  };

  useEffect(() => {
    const fetchSheds = async () => {
      try {
        const shedData = await shedApi.getSheds(0, 1000); // Fetch all sheds
        setSheds(shedData);
      } catch (error) {
        console.error('Failed to fetch sheds:', error);
        // Optionally set an error state for sheds
      }
    };

    fetchSheds();
  }, []); // Empty dependency array to run only once on mount

  useEffect(() => {
    const fetchBatches = async () => {
      setLoading(true);
      try {
        const data = await dailyBatchApi.getDailyBatches(batchDate);
        // Normalize response: API might return [], null, or an object containing the array.
        const batchesData: DailyBatch[] = Array.isArray(data)
          ? (data as DailyBatch[])
          : (data && Array.isArray((data as any).data))
            ? (data as any).data as DailyBatch[]
            : [];

        setBatches(batchesData);

        // Clear any previous error if fetch succeeded
        setError(null);
      } catch (err) {
        console.error('Error fetching batches:', err);
        setError('Failed to load batches');
      } finally {
        setLoading(false);
      }
    };
    fetchBatches();
  }, [batchDate]);

  const fetchFeedUsageData = async (date: string, bId?: number) => {
    try {
      const usage = await compositionApi.getFeedUsageByDate(date, bId);
      setFeedUsage(usage);
    } catch (err: any) {
      setFeedUsage(null);
    }
  };

  const fetchInventoryUsageData = async (date: string, bId?: number) => {
    try {
      const usage = await inventoryItemApi.getInventoryUsageByDate(date, bId);
      setInventoryUsage(usage);
    } catch (err: any) {
      setInventoryUsage(null);
    }
  };

  // Optimized: Fetch feed usage in parallel if no shed selected
  useEffect(() => {
    if (!selectedShedNo) {
      fetchFeedUsageData(batchDate, undefined);
      fetchInventoryUsageData(batchDate, undefined);
    }
  }, [batchDate, selectedShedNo]);

  // Optimized: Fetch feed usage dependent on batches if shed IS selected
  useEffect(() => {
    if (selectedShedNo && !loading) {
      const selectedShed = sheds.find(s => s.shed_no === selectedShedNo);
      const batch = selectedShed ? batches.find(b => b.shed_id === selectedShed.id) : undefined;
      if (batch) {
        fetchFeedUsageData(batchDate, batch.batch_id);
        fetchInventoryUsageData(batchDate, batch.batch_id);
      } else {
        setFeedUsage(null);
        setInventoryUsage(null);
      }
    }
  }, [batchDate, selectedShedNo, loading, batches, sheds]);

  useEffect(() => {
    sessionStorage.setItem(BATCH_DATE_KEY, batchDate);
  }, [batchDate]);

  const filteredBatches = useMemo(() => {
    const processed = batches.map(batch => ({
      ...batch,
      shed_no: sheds.find(s => s.id === batch.shed_id)?.shed_no || batch.shed_no
    }));
    return selectedShedNo
      ? processed.filter(b => b.shed_no === selectedShedNo)
      : processed;
  }, [batches, sheds, selectedShedNo]);

  const stats = useMemo(() => {
    const totalBirds = filteredBatches.reduce((sum, b) => sum + (b.closing_count || 0), 0);
    const totalEggs = filteredBatches.reduce((sum, b) => sum + ((b.table_eggs || 0) + (b.jumbo || 0) + (b.cr || 0)), 0);
    const openingCount = filteredBatches.reduce((sum, b) => sum + (b.opening_count || 0), 0);
    const mortality = filteredBatches.reduce((sum, b) => sum + (b.mortality || 0), 0);
    const culls = filteredBatches.reduce((sum, b) => sum + (b.culls || 0), 0);
    const birdsAdded = filteredBatches.reduce((sum, b) => sum + (b.birds_added || 0), 0);
    const layerBatches = filteredBatches.filter(b => b.batch_type === 'Layer');
    const avgHD = layerBatches.length > 0 ? Number(((layerBatches.reduce((sum, b) => sum + (b.hd || 0), 0) / layerBatches.length) * 100).toFixed(2)) : 0;
    const avgStandardHD = layerBatches.length > 0
      ? layerBatches.reduce((sum, b) => sum + (b.standard_hen_day_percentage || 0), 0) / layerBatches.length
      : 0;
    return { totalBirds, totalEggs, openingCount, mortality, culls, birdsAdded, avgHD, avgStandardHD };
  }, [filteredBatches]);

  const cards = [
    {
      title: "Total Birds",
      mainValue: stats.totalBirds,
      icon: Bird,
      subValues: [
        { label: "Opening", value: stats.openingCount },
        { label: "Mortality", value: stats.mortality },
        { label: "Culls", value: stats.culls },
        { label: "Birds Added", value: stats.birdsAdded }
      ]
    },
    {
      title: "Material Usage",
      mainValue: (feedUsage?.total_feed || 0) + (inventoryUsage?.total_used || 0),
      icon: Package,
      subValues: [
        // Feed section
        ...(feedUsage?.feed_breakdown.map(fb => ({
          label: `Feed: ${fb.composition_name || fb.feed_type}`,
          value: fb.amount,
          subValue: fb.composition_items?.map(ci =>
            `${ci.inventory_item_name}: ${ci.weight}${ci.unit}`
          ).join(', ')
        })) || []),
        // Direct inventory section
        ...(inventoryUsage?.breakdown
          .filter(item => !item.name?.toLowerCase().includes('feed')) // Exclude feed items
          .map(item => ({
            label: item.name || `Item ${item.inventory_item_id}`,
            value: item.amount,
            subValue: item.unit
          })) || [])
      ]
    },
    {
      title: "Total Eggs",
      mainValue: stats.totalEggs,
      icon: Egg,
      subValues: [
        { label: "Normal", value: filteredBatches.reduce((sum, b) => sum + (b.table_eggs || 0), 0) },
        { label: "Jumbo", value: filteredBatches.reduce((sum, b) => sum + (b.jumbo || 0), 0) },
        { label: "Crack", value: filteredBatches.reduce((sum, b) => sum + (b.cr || 0), 0) }
      ]
    },
  ];

  return (
    <div className="container">
      <KeyboardShortcutsIndicator />
      <div className="card shadow-sm mb-4">
        <div className="card-body p-4">
          <div className="mb-4">
            <div className="row g-3">
              <div className="col-12 col-md-6">
                <div className="d-flex align-items-center">
                  <label className="form-label me-3 mb-0">Batch Date</label>
                  <CustomDatePicker
                    id="batch-date-picker"
                    selected={batchDate ? new Date(batchDate) : null}
                    onChange={(date: Date | null) => date && setBatchDate(date.toISOString().split('T')[0])}
                    dateFormat="dd-MM-yyyy"
                    className="form-control"
                    placeholderText="Select a date"
                    showMonthDropdown
                    showYearDropdown
                  />
                </div>
              </div>
              <div className="col-12 col-md-6">
                <div className="d-flex align-items-center">
                  <label className="form-label me-3 mb-0">Shed</label>
                  <StyledSelect
                    inputId="shed-filter-select"
                    value={{ value: selectedShedNo, label: selectedShedNo || "All Sheds" }}
                    onChange={(option) => setSelectedShedNo(option ? String(option.value) : "")}
                    options={[
                      { value: "", label: "All Sheds" },
                      ...sheds.map(shed => ({
                        value: shed.shed_no,
                        label: shed.shed_no
                      }))
                    ]}
                    placeholder="Select a Shed"
                  />
                </div>
              </div>
            </div>
          </div>
          <div className="mb-4">
            <HeaderCardGroup cards={cards} loading={loading} error={error} onViewDetails={handleViewFeedDetails} />
          </div>
          <div className="mb-4">
            <GraphsSection
              henDayValue={stats.avgHD}
              standardHenDayPercentage={stats.avgStandardHD}
              henDayDeviation={henDayDeviation}
              loading={loading}
              error={error}
            />
          </div>
          <div>
            {loading ? (
              <div className="text-center">Loading batches...</div>
            ) : error ? (
              <div className="text-center text-danger">{error}</div>
            ) : filteredBatches.length > 0 ? (
              <BatchTable batches={filteredBatches} loading={loading} error={error} />
            ) : (<div className="text-center">No batches found for the selected filters.</div>)}
          </div>
        </div>
      </div>

      {/* Report Download Section */}
      <div className="card shadow-sm mb-4">
        <div className="card-header bg-primary text-white py-3">
          <h5 className="card-title mb-0">Report</h5>
        </div>
        <div className="card-body">
          <div className="row g-3 align-items-end">
            <div className="col-auto d-flex align-items-center mt-3">
              <label className="form-label me-3 mb-0">Start Date</label>
              <CustomDatePicker
                id="report-start-date-picker"
                selected={startDate ? new Date(startDate) : null}
                onChange={(date: Date | null) => date && setStartDate(date.toISOString().split('T')[0])}
                maxDate={endDate ? new Date(endDate) : new Date()}
                dateFormat="dd-MM-yyyy"
                className="form-control"
                placeholderText="Select start date"
                dropdownMode="select"
                showMonthDropdown
                showYearDropdown
              />
            </div>
            <div className="col-auto d-flex align-items-center mt-3">
              <label className="form-label me-3 mb-0">End Date</label>
              <CustomDatePicker
                selected={endDate ? new Date(endDate) : null}
                onChange={(date: Date | null) => date && setEndDate(date.toISOString().split('T')[0])}
                minDate={startDate ? new Date(startDate) : undefined}
                maxDate={new Date()}
                dateFormat="dd-MM-yyyy"
                className="form-control"
                placeholderText="Select end date"
                showMonthDropdown
                showYearDropdown
                dropdownMode="select"
              />
            </div>
            <div className="col-12 col-md-4 d-flex align-items-end justify-content-start justify-content-md-start">
              <button
                className="btn btn-primary mb-2"
                onClick={handleDownloadReport}
              >
                View Data
              </button>
              {dateRangeError && (
                <div className="text-danger mt-2">
                  {dateRangeError}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Feed Details Modal */}
      <ListModal
        show={showFeedModal}
        onHide={handleCloseFeedModal}
        title={feedModalTitle}
        items={feedModalItems}
      />
    </div>
  );
};

export default DashboardIndex;